import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import UserPickerDialog from './UserPickerDialog';

const mockFetchUsers = vi.fn();
vi.mock('@festie/shared/services/admin', () => ({
  fetchAdminUsers: (...a: unknown[]) => mockFetchUsers(...a),
}));

const alice = { id: 'u1', username: 'alice', email: 'alice@example.com' };
const bob = { id: 'u2', username: 'bob', email: 'bob@example.com' };

beforeEach(() => {
  vi.clearAllMocks();
  mockFetchUsers.mockResolvedValue({ users: [alice, bob], nextCursor: null, total: 2 });
});

function setup(props: Partial<React.ComponentProps<typeof UserPickerDialog>> = {}) {
  const onPick = vi.fn().mockResolvedValue(undefined);
  render(<UserPickerDialog open onOpenChange={() => {}} title="Add a member" onPick={onPick} {...props} />);
  return onPick;
}

describe('UserPickerDialog', () => {
  it('shows Already a member for a member and no Add button', async () => {
    setup({ existingUserIds: ['u1'] });
    expect(await screen.findByText('@alice')).toBeInTheDocument();
    expect(screen.getByText('Already a member')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Add @/ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Add @bob' })).toBeInTheDocument();
  });

  it('disables Add when the crew is full', async () => {
    setup({ fullMessage: 'This crew is full.' });
    await screen.findByText('@alice');
    expect(screen.getByText('This crew is full.')).toBeInTheDocument();
    for (const b of screen.getAllByRole('button', { name: /^Add @/ })) expect(b).toBeDisabled();
  });

  it('calls onPick with the user', async () => {
    const onPick = setup();
    await screen.findByText('@bob');
    await userEvent.click(screen.getAllByRole('button', { name: /^Add @/ })[1]!);
    expect(onPick).toHaveBeenCalledWith(bob);
  });

  it('says when more users match than the ten shown', async () => {
    mockFetchUsers.mockResolvedValue({ users: [alice, bob], nextCursor: 'c', total: 42 });
    setup();
    expect(await screen.findByText('Showing 10 of 42. Type more to narrow.')).toBeInTheDocument();
  });

  it('stays quiet about the cap when everything fits', async () => {
    setup();
    await screen.findByText('@alice');
    expect(screen.queryByText(/Type more to narrow/)).toBeNull();
  });

  it('shows a Searching status until the results arrive', async () => {
    setup();
    expect(screen.getByRole('status')).toHaveTextContent('Searching…');
    await screen.findByText('@bob');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('offers Try again after a failed search and shows the people when it works', async () => {
    mockFetchUsers.mockRejectedValueOnce(new Error('boom'));
    setup();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('@bob')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('drops a failed Add when the next search starts', async () => {
    setup({ onPick: vi.fn().mockRejectedValue(new Error('boom')) });
    await userEvent.click(await screen.findByRole('button', { name: 'Add @bob' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox', { name: 'Search users' }), 'a');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('ignores the answer to an older search that arrives last', async () => {
    const answers: Record<string, (found: { users: (typeof bob)[]; total: number }) => void> = {};
    mockFetchUsers.mockImplementation(({ search }: { search: string }) => new Promise((resolve) => (answers[search] = resolve)));
    setup();
    const field = screen.getByRole('textbox', { name: 'Search users' });
    await userEvent.type(field, 'al');
    await vi.waitFor(() => expect(answers).toHaveProperty('al'));
    await userEvent.clear(field);
    await userEvent.type(field, 'bo');
    await vi.waitFor(() => expect(answers).toHaveProperty('bo'));
    await act(async () => answers.bo!({ users: [bob], total: 1 }));
    expect(screen.getByText('@bob')).toBeInTheDocument();
    await act(async () => answers.al!({ users: [alice], total: 1 }));
    expect(screen.getByText('@bob')).toBeInTheDocument();
    expect(screen.queryByText('@alice')).toBeNull();
  });

  it('keeps searching, without an error, when an older search fails late', async () => {
    const fails: Record<string, (reason: Error) => void> = {};
    mockFetchUsers.mockImplementation(({ search }: { search: string }) => new Promise((_, reject) => (fails[search] = reject)));
    setup();
    const field = screen.getByRole('textbox', { name: 'Search users' });
    await userEvent.type(field, 'al');
    await vi.waitFor(() => expect(fails).toHaveProperty('al'));
    await userEvent.clear(field);
    await userEvent.type(field, 'bo');
    await vi.waitFor(() => expect(fails).toHaveProperty('bo'));
    await act(async () => fails.al!(new Error('boom')));
    expect(screen.getByRole('status')).toHaveTextContent('Searching…');
    expect(screen.queryByRole('alert')).toBeNull();
    await act(async () => fails.bo!(new Error('boom')));
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('gives the focus back to the field from the X in it', async () => {
    setup();
    const field = screen.getByRole('textbox', { name: 'Search users' });
    await userEvent.type(field, 'al');
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(field).toHaveValue('');
    expect(field).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull();
  });

  it('names the search that found nobody, and Clear search gives the field back', async () => {
    mockFetchUsers.mockImplementation(({ search }: { search: string }) =>
      Promise.resolve({ users: search ? [] : [alice, bob], nextCursor: null, total: search ? 0 : 2 }),
    );
    setup();
    const field = screen.getByRole('textbox', { name: 'Search users' });
    await userEvent.type(field, 'zzzz');
    expect(await screen.findByText('No one called "zzzz"')).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Clear search' }).at(-1)!);
    expect(field).toHaveValue('');
    expect(field).toHaveFocus();
    expect(await screen.findByText('@alice')).toBeInTheDocument();
  });

  it('starts empty each time it opens', async () => {
    const props = { onOpenChange: () => {}, title: 'Add a member', onPick: vi.fn() };
    const { rerender } = render(<UserPickerDialog open {...props} />);
    await userEvent.type(screen.getByRole('textbox', { name: 'Search users' }), 'bo');
    rerender(<UserPickerDialog open={false} {...props} />);
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    rerender(<UserPickerDialog open {...props} />);
    expect(await screen.findByRole('textbox', { name: 'Search users' })).toHaveValue('');
  });
});

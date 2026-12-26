import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RenameCrewDialog from './RenameCrewDialog';

const toast = vi.fn();
const toastError = vi.fn();
const updateCrew = vi.fn();

vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast, toastError }) }));
vi.mock('@festie/shared/stores', () => ({
  useCrewStore: (select: (s: { updateCrew: typeof updateCrew }) => unknown) => select({ updateCrew }),
}));

beforeEach(() => {
  toast.mockClear();
  toastError.mockClear();
  updateCrew.mockReset();
});

describe('RenameCrewDialog', () => {
  it('opens with the current name and saves the trimmed new name', async () => {
    updateCrew.mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<RenameCrewDialog crewId="c1" crewName="Squad" />);
    await user.click(screen.getByRole('button', { name: 'Rename crew' }));
    const field = await screen.findByRole('textbox', { name: 'Rename crew' });
    expect(field).toHaveValue('Squad');
    await user.clear(field);
    await user.type(field, '  Pack  ');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(updateCrew).toHaveBeenCalledWith('c1', { name: 'Pack' }));
    expect(toast).toHaveBeenCalledWith(expect.any(String), 'success');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('keeps the dialog open and shows the failure inside it', async () => {
    updateCrew.mockRejectedValue(new Error('nope'));
    const user = userEvent.setup();
    render(<RenameCrewDialog crewId="c1" crewName="Squad" />);
    await user.click(screen.getByRole('button', { name: 'Rename crew' }));
    await user.type(await screen.findByRole('textbox', { name: 'Rename crew' }), 'x');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('nope');
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('says Working while it saves and sends the name once, however often Enter is pressed', async () => {
    let answer!: () => void;
    updateCrew.mockReturnValue(new Promise<void>((resolve) => (answer = resolve)));
    const user = userEvent.setup();
    render(<RenameCrewDialog crewId="c1" crewName="Squad" />);
    await user.click(screen.getByRole('button', { name: 'Rename crew' }));
    await user.type(await screen.findByRole('textbox', { name: 'Rename crew' }), 'x{Enter}{Enter}{Enter}');
    expect(updateCrew).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Working…' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    answer();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it('can be sent again after a failure', async () => {
    updateCrew.mockRejectedValueOnce(new Error('nope')).mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<RenameCrewDialog crewId="c1" crewName="Squad" />);
    await user.click(screen.getByRole('button', { name: 'Rename crew' }));
    await user.type(await screen.findByRole('textbox', { name: 'Rename crew' }), 'x{Enter}');
    await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(updateCrew).toHaveBeenCalledTimes(2);
  });

  it('returns focus to the Rename button when closed with Escape', async () => {
    const user = userEvent.setup();
    render(<RenameCrewDialog crewId="c1" crewName="Squad" />);
    const trigger = screen.getByRole('button', { name: 'Rename crew' });
    await user.click(trigger);
    await screen.findByRole('dialog');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });
});

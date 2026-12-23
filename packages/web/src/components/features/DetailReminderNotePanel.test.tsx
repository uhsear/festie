import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('./DetailReminderPicker', () => ({ default: () => <div data-testid="reminder-picker" /> }));
const readOnlyMock = vi.hoisted(() => ({ value: false }));
vi.mock('@festie/shared/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@festie/shared/hooks')>()),
  useFestivalReadOnly: () => readOnlyMock.value,
}));

import DetailReminderNotePanel from './DetailReminderNotePanel';

const props = {
  myReminder: undefined as number | undefined,
  reminderBusy: null as null,
  onReminderClick: vi.fn(async () => {}),
  canRemind: true,
  personalNote: '',
  onPersonalChange: vi.fn(),
};

describe('DetailReminderNotePanel', () => {
  it.each([
    [{}, 'Remind me · Add a note'],
    [{ myReminder: 15, personalNote: 'x' }, 'Reminder 15 min before · Note added'],
    [{ canRemind: false }, 'Add a note'],
  ])('summarises the state', (over, text) => {
    render(<DetailReminderNotePanel {...props} {...over} />);
    expect(screen.getByRole('button')).toHaveTextContent(text);
  });

  it('shows a bell only while a reminder is possible, and a note icon once the set is over', () => {
    const { container, rerender } = render(<DetailReminderNotePanel {...props} />);
    expect(container.querySelector('svg.lucide-bell')).not.toBeNull();
    rerender(<DetailReminderNotePanel {...props} canRemind={false} />);
    expect(container.querySelector('svg.lucide-bell')).toBeNull();
    expect(container.querySelector('svg.lucide-sticky-note')).not.toBeNull();
  });

  it('toggles the panel with aria-expanded', async () => {
    const user = userEvent.setup();
    const onExpand = vi.fn();
    render(<DetailReminderNotePanel {...props} onExpand={onExpand} />);
    const button = screen.getByRole('button');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByLabelText('Your note')).not.toBeInTheDocument();
    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByLabelText('Your note')).toBeInTheDocument();
    expect(screen.getByTestId('reminder-picker')).toBeInTheDocument();
    expect(onExpand).toHaveBeenCalled();
    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('hides the reminder chips when canRemind is false', async () => {
    render(<DetailReminderNotePanel {...props} canRemind={false} />);
    await userEvent.setup().click(screen.getByRole('button'));
    expect(screen.queryByTestId('reminder-picker')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Your note')).toBeInTheDocument();
  });

  it('read-only: shows an existing note directly, locked, and nothing without one', () => {
    readOnlyMock.value = true;
    try {
      const { container, rerender } = render(<DetailReminderNotePanel {...props} canRemind={false} />);
      expect(container).toBeEmptyDOMElement();
      rerender(<DetailReminderNotePanel {...props} canRemind={false} personalNote="rail" />);
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
      expect(screen.getByLabelText('Your note')).toHaveValue('rail');
      expect(screen.getByLabelText('Your note')).toHaveAttribute('readonly');
    } finally {
      readOnlyMock.value = false;
    }
  });

  it('reports note edits', async () => {
    const onPersonalChange = vi.fn();
    render(<DetailReminderNotePanel {...props} onPersonalChange={onPersonalChange} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button'));
    await user.type(screen.getByLabelText('Your note'), 'a');
    expect(onPersonalChange).toHaveBeenCalledWith('a');
  });

  it('shows a failed note save with a Retry that calls the retry function', async () => {
    const onRetryPersonal = vi.fn();
    render(<DetailReminderNotePanel {...props} personalStatus="failed" onRetryPersonal={onRetryPersonal} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Add a note/ }));
    expect(screen.getByText(/Not saved\./)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetryPersonal).toHaveBeenCalledTimes(1);
  });
});

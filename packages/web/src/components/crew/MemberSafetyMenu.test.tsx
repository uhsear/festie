import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiClientError } from '@festie/shared/services/api';
import { useModerationStore } from '@festie/shared/stores/moderationStore';
import { onLazyLoadFailed } from '../../lib/lazyMount';
import MemberSafetyMenu from './MemberSafetyMenu';

const toast = vi.fn();
const toastError = vi.fn();
vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast, toastError }) }));

const svc = vi.hoisted(() => ({ reportUser: vi.fn(), blockUser: vi.fn(), unblockUser: vi.fn() }));
vi.mock('@festie/shared/services/moderation', () => svc);

const form = vi.hoisted(() => ({ fail: false }));
vi.mock('../features/ReportDialog', (importOriginal) => {
  if (form.fail) throw new Error('chunk failed');
  return importOriginal();
});

const renderMenu =() => render(<MemberSafetyMenu crewId="c1" userId="u2" displayName="Bob" />);
const openMenu = () => userEvent.click(screen.getByRole('button', { name: 'Report or block: Bob' }));

describe('MemberSafetyMenu', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useModerationStore.setState({ blockedUserIds: [] });
  });

  // Keep this first: the form stays loaded for the rest of the file.
  it('says so when the report form does not load, and opens it on the next tap', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const told = vi.fn();
    const stop = onLazyLoadFailed(told);
    form.fail = true;
    renderMenu();
    const report = async () => {
      await openMenu();
      await userEvent.click(screen.getByRole('menuitem', { name: 'Report' }));
    };
    await report();
    await waitFor(() => expect(told).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    form.fail = false;
    await report();
    expect(await screen.findByRole('dialog', { name: 'Report this member' })).toBeInTheDocument();
    expect(told).toHaveBeenCalledTimes(1);
    stop();
    logged.mockRestore();
  });

  it('offers Report and Block for an unblocked member', async () => {
    renderMenu();
    await openMenu();
    expect(screen.getByRole('menuitem', { name: 'Report' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Block' })).toBeInTheDocument();
    expect(screen.queryByText('Blocked')).not.toBeInTheDocument();
  });

  it('announces the trigger as a menu button', () => {
    renderMenu();
    expect(screen.getByRole('button', { name: 'Report or block: Bob' })).toHaveAttribute('aria-haspopup', 'menu');
  });

  it('renders the panel outside the member row so later rows cannot cover it', async () => {
    const { container } = renderMenu();
    await openMenu();
    const panel = screen.getByRole('menu', { name: 'Report or block: Bob' });
    expect(container.contains(panel)).toBe(false);
    expect(screen.getByRole('button', { name: 'Report or block: Bob' })).toHaveAttribute('aria-controls', panel.id);
  });

  it('starts the panel under the button, but never so low that its two rows leave the window', async () => {
    renderMenu();
    const button = screen.getByRole('button', { name: 'Report or block: Bob' });
    vi.spyOn(button.parentElement!, 'getBoundingClientRect').mockReturnValue(new DOMRect(300, 780, 44, 44));
    await userEvent.click(button);
    expect(screen.getByRole('menu').style.top.replaceAll(' ', '')).toBe('min(828px,100dvh-6.5rem)');
  });

  it('focuses the first item, moves with arrow keys and returns focus to the trigger on Escape', async () => {
    renderMenu();
    await openMenu();
    expect(screen.getByRole('menuitem', { name: 'Report' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Block' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Report' })).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Report or block: Bob' })).toHaveFocus();
  });

  it('drops the panel at once, with no exit, when the window resizes', async () => {
    renderMenu();
    await openMenu();
    fireEvent(window, new Event('resize'));
    expect(screen.queryByRole('menu', { hidden: true })).not.toBeInTheDocument();
  });

  it.each(['Report', 'Block'])('returns focus to the trigger when the %s dialog is dismissed', async (item) => {
    renderMenu();
    await openMenu();
    await userEvent.click(screen.getByRole('menuitem', { name: item }));
    await screen.findByRole('dialog');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Report or block: Bob' })).toHaveFocus());
  });

  it('asks for confirmation, then blocks and shows a toast', async () => {
    svc.blockUser.mockResolvedValue(undefined);
    renderMenu();
    await openMenu();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Block' }));
    expect(svc.blockUser).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Block' }));
    expect(svc.blockUser).toHaveBeenCalledWith('u2', 'c1');
    expect(toast).toHaveBeenCalledWith('Member blocked', 'success');
  });

  it('shows Blocked and Unblock for a blocked member', async () => {
    useModerationStore.setState({ blockedUserIds: ['u2'] });
    svc.unblockUser.mockResolvedValue(undefined);
    renderMenu();
    expect(screen.getByText('Blocked')).toBeInTheDocument();
    await openMenu();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Unblock' }));
    expect(svc.unblockUser).toHaveBeenCalledWith('u2', 'c1');
    expect(toast).toHaveBeenCalledWith('Member unblocked', 'success');
  });

  it('shows an error toast when the block fails', async () => {
    svc.blockUser.mockRejectedValue(new ApiClientError('nope', 500));
    renderMenu();
    await openMenu();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Block' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Block' }));
    expect(toastError).toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });
});

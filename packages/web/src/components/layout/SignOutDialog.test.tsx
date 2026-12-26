import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CHECKIN_COPY, COPY } from '@festie/shared/constants';
import { api, ApiClientError } from '@festie/shared/services';
import { useAuthStore } from '@festie/shared/stores/authStore';
import { useCrewStore } from '@festie/shared/stores/crewStore';
import SignOutDialog from './SignOutDialog';

const inMinutes = (min: number) => ({ dueAt: new Date(Date.now() + min * 60_000).toISOString(), minutes: 15 });
const onSignOut = vi.fn();
const onOpenChange = vi.fn();
const onReady = vi.fn();
const show = () => render(<SignOutDialog open onOpenChange={onOpenChange} onSignOut={onSignOut} onReady={onReady} />);
let person = 0;

describe('SignOutDialog', () => {
  beforeEach(() => {
    onSignOut.mockReset();
    onOpenChange.mockReset();
    onReady.mockReset();
    useAuthStore.setState({ user: { id: `me${++person}` } as never });
    useCrewStore.setState({ crews: [{ id: 'c1' }] as never, activeCrew: { id: 'c1' } as never });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState({ user: null });
    useCrewStore.setState({ crews: [], activeCrew: null });
  });

  it('asks the plain question when no timer runs', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ checkin: null });
    show();
    expect(await screen.findByRole('dialog')).toHaveAccessibleDescription(COPY.auth.signOutConfirm(0));
    expect(screen.queryByRole('button', { name: COPY.auth.signOutEndTimer })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });

  it('is not there before it knows about a timer, so nobody confirms past the warning', async () => {
    let answer!: (res: unknown) => void;
    vi.spyOn(api, 'get').mockReturnValue(new Promise((resolve) => (answer = resolve)) as never);
    show();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onReady).not.toHaveBeenCalled();
    answer({ checkin: inMinutes(15) });
    expect(await screen.findByRole('dialog')).toHaveAccessibleDescription(COPY.auth.signOutConfirm(0, true));
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it('says so when the server gave no answer about a timer', async () => {
    vi.spyOn(api, 'get').mockRejectedValue(new ApiClientError('x', 0, undefined, undefined, true));
    show();
    expect(await screen.findByRole('dialog')).toHaveAccessibleDescription(COPY.auth.signOutConfirm(0, 'unknown'));
    expect(screen.queryByRole('button', { name: COPY.auth.signOutEndTimer })).toBeNull();
  });

  it('leaves the timer alone on a plain sign-out', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ checkin: inMinutes(15) });
    const post = vi.spyOn(api, 'post');
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    expect(onSignOut).toHaveBeenCalledTimes(1);
    expect(post).not.toHaveBeenCalled();
  });

  it('ends the timer first when asked, then signs out', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ checkin: inMinutes(15) });
    const post = vi.spyOn(api, 'post').mockResolvedValue({ cleared: true });
    show();
    await userEvent.click(await screen.findByRole('button', { name: COPY.auth.signOutEndTimer }));
    await waitFor(() => expect(onSignOut).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledWith('/crews/c1/checkin/done');
    expect(post).toHaveBeenCalledBefore(onSignOut);
  });

  it('keeps the person signed in when the timer could not be ended, and says why', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ checkin: inMinutes(15) });
    vi.spyOn(api, 'post').mockRejectedValueOnce(new ApiClientError('x', 0, undefined, undefined, true)).mockResolvedValueOnce({ cleared: false });
    show();
    const end = await screen.findByRole('button', { name: COPY.auth.signOutEndTimer });
    await userEvent.click(end);
    expect(await screen.findByRole('alert')).toHaveTextContent('your timer is still running');
    expect(onSignOut).not.toHaveBeenCalled();
    // It ran out meanwhile: the crew got an SOS, and only a signed-in person can clear it.
    vi.mocked(api.get).mockResolvedValue({ checkin: null });
    await userEvent.click(screen.getByRole('button', { name: COPY.auth.signOutEndTimer }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(CHECKIN_COPY.ended));
    expect(screen.queryByRole('button', { name: COPY.auth.signOutEndTimer })).toBeNull();
    expect(onSignOut).not.toHaveBeenCalled();
  });
});

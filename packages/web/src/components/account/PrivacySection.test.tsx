import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PrivacySection from './PrivacySection';
import PublicScheduleSection from './PublicScheduleSection';
import SignInMethodsSection from './SignInMethodsSection';
import type { QueryClient } from '@tanstack/react-query';
import { createTestQueryClient, renderWithQueryClient } from '../../test-utils';
import { api } from '@festie/shared/services/api';
import { useAuthStore } from '@festie/shared/stores/authStore';
import { useCrewStore } from '@festie/shared/stores/crewStore';
import { useLiveLocationStore } from '@festie/shared/stores/liveLocationStore';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { useModerationStore } from '@festie/shared/stores/moderationStore';
import { ACCOUNT_COPY, MODERATION_COPY, PRIVACY_COPY } from '@festie/shared/constants';

const mockToast = vi.fn();
vi.mock('../../lib/toastContext', () => ({
  useToast: () => ({ toast: mockToast, toastError: vi.fn() }),
}));

const mockFetchStatus = vi.fn();
const mockStop = vi.fn();
vi.mock('@festie/shared/services/sharing', () => ({
  fetchSharingStatus: () => mockFetchStatus(),
  stopAllSharing: () => mockStop(),
  resetShareLinks: vi.fn(),
}));

const mockIdentities = vi.fn();
const mockUnlink = vi.fn();
vi.mock('@festie/shared/services/oauth', () => ({
  listIdentities: () => mockIdentities(),
  getProviders: () => Promise.resolve({ google: null, apple: null, discord: {} }),
  linkIdentity: vi.fn(),
  unlinkIdentity: (...a: unknown[]) => mockUnlink(...a),
  setPassword: vi.fn(),
}));
vi.mock('../auth/ProviderButtons', () => ({ default: () => null }));
vi.mock('../../hooks/useReauthPrompt', () => ({ useReauthPrompt: () => ({ ask: vi.fn(), reauthDialog: null }) }));

function setUser(over: Record<string, unknown> = {}) {
  useAuthStore.setState({
    user: { id: 'u1', username: 'me', publicSchedule: false, ...over } as never,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockFetchStatus.mockResolvedValue({ publicSchedule: false, publicFestival: null, linksResetAt: null, statusLocations: [] });
  mockStop.mockResolvedValue({ clearedStatusLocations: 0 });
  setUser();
  useLiveLocationStore.setState({ shareIntent: null });
  useCrewStore.setState({ crews: [], activeCrew: null, crewStatuses: [] });
  useUIStore.setState({ offlineMode: false });
  useModerationStore.setState({ load: vi.fn().mockResolvedValue(undefined), unblock: vi.fn().mockResolvedValue(undefined), blockedUsers: [], loaded: true });
});

describe('PrivacySection', () => {
  it('shows the empty state when nobody is blocked', async () => {
    renderWithQueryClient(<PrivacySection />);
    expect(await screen.findByText(MODERATION_COPY.blockedListEmpty)).toBeInTheDocument();
  });

  it('does not claim nobody is blocked until the list has loaded', async () => {
    useModerationStore.setState({ loaded: false });
    renderWithQueryClient(<PrivacySection />);
    expect(await screen.findByText(MODERATION_COPY.blockedListChecking)).toBeInTheDocument();
    expect(screen.queryByText(MODERATION_COPY.blockedListEmpty)).toBeNull();
  });

  it('shows an error with a retry when the blocked list fails to load', async () => {
    useModerationStore.setState({ loaded: false, load: vi.fn().mockRejectedValue(new Error('boom')) });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderWithQueryClient(<PrivacySection />);
    expect(await screen.findByText(MODERATION_COPY.blockedListLoadFailed)).toBeInTheDocument();
    expect(screen.queryByText(MODERATION_COPY.blockedListEmpty)).toBeNull();
  });

  it('lists blocked people and unblocks one', async () => {
    useModerationStore.setState({
      blockedUsers: [{ userId: 'u2', username: 'bob', name: 'Bob B', createdAt: '2026-11-26T00:00:00.000Z' }],
    });
    renderWithQueryClient(<PrivacySection />);
    await userEvent.click(await screen.findByRole('button', { name: `${MODERATION_COPY.unblockAction} Bob B` }));
    expect(useModerationStore.getState().unblock).toHaveBeenCalledWith('u2');
  });

  it('renders the four labels and the guarantee line, without the public page, which has its own section, or the price line', async () => {
    renderWithQueryClient(<PrivacySection />);
    await waitFor(() => expect(mockFetchStatus).toHaveBeenCalled());
    expect(screen.queryByText(PRIVACY_COPY.publicPage.label)).not.toBeInTheDocument();
    for (const label of [
      PRIVACY_COPY.paymentHandles.label,
      PRIVACY_COPY.liveLocation.label,
      PRIVACY_COPY.statusLocation.label,
      PRIVACY_COPY.profile.label,
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(screen.getByText(PRIVACY_COPY.noFriendGraph)).toBeInTheDocument();
    expect(screen.queryByText(/offline mode included/)).not.toBeInTheDocument();
  });

  it('disables Stop all sharing with nothing shared and shows the hint', async () => {
    renderWithQueryClient(<PrivacySection />);
    expect(await screen.findByText(PRIVACY_COPY.stopHintNone)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: PRIVACY_COPY.stopButton })).toBeDisabled();
  });

  it('disables Stop all sharing when offline', async () => {
    setUser({ publicSchedule: true });
    useUIStore.setState({ offlineMode: true });
    renderWithQueryClient(<PrivacySection />);
    await waitFor(() => expect(mockFetchStatus).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: PRIVACY_COPY.stopButton })).toBeDisabled();
  });

  it('confirms, stops and toasts', async () => {
    const user = userEvent.setup();
    setUser({ publicSchedule: true });
    renderWithQueryClient(<PrivacySection />);
    await user.click(screen.getByRole('button', { name: PRIVACY_COPY.stopButton }));
    await user.click(await screen.findByRole('button', { name: PRIVACY_COPY.confirmButton }));
    await waitFor(() => expect(mockStop).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockToast).toHaveBeenCalledWith('Sharing stopped.', 'success'));
  });

  it('counts crews from the server status locations', async () => {
    mockFetchStatus.mockResolvedValue({
      publicSchedule: false,
      publicFestival: null,
      linksResetAt: null,
      statusLocations: [
        { crewId: 'a', crewName: 'A', capturedAt: null },
        { crewId: 'b', crewName: 'B', capturedAt: null },
      ],
    });
    renderWithQueryClient(<PrivacySection />);
    expect(await screen.findByText('2 crews see where you were last.')).toBeInTheDocument();
  });

  it('keeps Stop all sharing enabled and offers a retry when the status check fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockFetchStatus.mockRejectedValueOnce(new Error('network'));
    renderWithQueryClient(<PrivacySection />);
    expect(await screen.findByText(PRIVACY_COPY.checkFailed)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: PRIVACY_COPY.stopButton })).toBeEnabled();
    expect(screen.queryByText(PRIVACY_COPY.stopHintNone)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: PRIVACY_COPY.checkRetry }));
    expect(await screen.findByText(PRIVACY_COPY.stopHintNone)).toBeInTheDocument();
  });

  const comeBackOnSlowNetwork = async (client: QueryClient) => {
    // Query drops an unused entry in a timer, also at gcTime 0.
    await new Promise((resolve) => setTimeout(resolve, 0));
    mockFetchStatus.mockReturnValue(new Promise(() => undefined));
    renderWithQueryClient(<PrivacySection />, client);
  };

  it('checks again on a later visit instead of showing the last answer', async () => {
    const client = createTestQueryClient();
    const { unmount } = renderWithQueryClient(<PrivacySection />, client);
    expect(await screen.findByText(PRIVACY_COPY.stopHintNone)).toBeInTheDocument();
    unmount();
    await comeBackOnSlowNetwork(client);
    expect(screen.getByText(ACCOUNT_COPY.checkingSharing)).toBeInTheDocument();
    expect(screen.queryByText(PRIVACY_COPY.stopHintNone)).not.toBeInTheDocument();
  });

  it('keeps no answer when the page is left before Stop all sharing finishes', async () => {
    let finishStop = (_result: { clearedStatusLocations: number }) => {};
    mockStop.mockReturnValue(new Promise((resolve) => { finishStop = resolve; }));
    setUser({ publicSchedule: true });
    const client = createTestQueryClient();
    const { unmount } = renderWithQueryClient(<PrivacySection />, client);
    await userEvent.click(screen.getByRole('button', { name: PRIVACY_COPY.stopButton }));
    await userEvent.click(await screen.findByRole('button', { name: PRIVACY_COPY.confirmButton }));
    unmount();
    await new Promise((resolve) => setTimeout(resolve, 0));
    finishStop({ clearedStatusLocations: 0 });
    await waitFor(() => expect(mockToast).toHaveBeenCalledWith(PRIVACY_COPY.done, 'success'));
    setUser();
    await comeBackOnSlowNetwork(client);
    expect(screen.getByText(ACCOUNT_COPY.checkingSharing)).toBeInTheDocument();
    expect(screen.queryByText(PRIVACY_COPY.stopHintNone)).not.toBeInTheDocument();
  });
});

describe('sharing status across the account page', () => {
  const discord = { provider: 'discord', email: 'a@discord.test', isPrivateEmail: false, createdAt: '2026-12-01' };
  let discordOn: boolean;

  beforeEach(() => {
    discordOn = false;
    let linked = true;
    mockIdentities.mockImplementation(async () => ({ hasPassword: true, identities: linked ? [discord] : [] }));
    mockUnlink.mockImplementation(async () => {
      linked = false;
      discordOn = false;
    });
    mockFetchStatus.mockImplementation(async () => ({
      publicSchedule: useAuthStore.getState().user?.publicSchedule === true,
      publicFestival: { id: 'f1', name: 'EDC Orlando' },
      linksResetAt: null,
      sharePicksDiscord: discordOn,
      statusLocations: [],
    }));
    mockStop.mockImplementation(async () => {
      discordOn = false;
      return { clearedStatusLocations: 0 };
    });
    vi.spyOn(api, 'get').mockImplementation(async () => ({ enabled: discordOn }) as never);
    vi.spyOn(api, 'put').mockImplementation(async (_path, body) => {
      discordOn = (body as { enabled: boolean }).enabled;
      return { enabled: discordOn } as never;
    });
  });

  const renderPage = () =>
    renderWithQueryClient(
      <>
        <SignInMethodsSection />
        <PrivacySection />
        <PublicScheduleSection />
      </>,
    );
  const discordSwitch = () => screen.findByRole('switch', { name: 'Share my picks in Discord' });
  const stopButton = () => screen.getByRole('button', { name: PRIVACY_COPY.stopButton });

  it('turning Discord sharing on updates the summary and enables Stop all sharing', async () => {
    renderPage();
    expect(await screen.findByText(PRIVACY_COPY.discordPicks.off)).toBeInTheDocument();
    expect(stopButton()).toBeDisabled();
    await waitFor(async () => expect(await discordSwitch()).toBeEnabled());
    await userEvent.click(await discordSwitch());
    expect(await screen.findByText(PRIVACY_COPY.discordPicks.on)).toBeInTheDocument();
    expect(stopButton()).toBeEnabled();
  });

  it('Stop all sharing turns the Discord switch off', async () => {
    discordOn = true;
    renderPage();
    await waitFor(async () => expect(await discordSwitch()).toHaveAttribute('aria-checked', 'true'));
    await waitFor(() => expect(stopButton()).toBeEnabled());
    await userEvent.click(stopButton());
    await userEvent.click(await screen.findByRole('button', { name: PRIVACY_COPY.confirmButton }));
    await waitFor(async () => expect(await discordSwitch()).toHaveAttribute('aria-checked', 'false'));
    expect(screen.getByText(PRIVACY_COPY.discordPicks.off)).toBeInTheDocument();
  });

  it('unlinking Discord updates the summary', async () => {
    discordOn = true;
    renderPage();
    expect(await screen.findByText(PRIVACY_COPY.discordPicks.on)).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Unlink Discord' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Unlink' }));
    expect(await screen.findByText(PRIVACY_COPY.discordPicks.off)).toBeInTheDocument();
  });

  it('reads the status once for both sections', async () => {
    setUser({ publicSchedule: true });
    renderPage();
    expect(await screen.findByText(PRIVACY_COPY.publicPage.showsFestival('EDC Orlando'))).toBeInTheDocument();
    expect(mockFetchStatus).toHaveBeenCalledTimes(1);
  });

  it('keeps Stop all sharing enabled when a later check fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    renderPage();
    expect(await screen.findByText(PRIVACY_COPY.stopHintNone)).toBeInTheDocument();
    await waitFor(async () => expect(await discordSwitch()).toBeEnabled());
    mockFetchStatus.mockRejectedValueOnce(new Error('network'));
    await userEvent.click(await discordSwitch());
    expect(await screen.findByText(PRIVACY_COPY.checkFailed)).toBeInTheDocument();
    expect(stopButton()).toBeEnabled();
  });
});

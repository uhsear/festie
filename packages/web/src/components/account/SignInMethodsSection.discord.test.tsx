import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithQueryClient } from '../../test-utils';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { DISCORD_CONSENT_VERSION } from '@festie/shared/constants/discordCopy';

const mockList = vi.fn();
vi.mock('@festie/shared/services/oauth', () => ({
  listIdentities: () => mockList(),
  getProviders: () => Promise.resolve({ google: null, apple: null, discord: {} }),
  linkIdentity: vi.fn(),
  unlinkIdentity: vi.fn(),
  setPassword: vi.fn(),
}));
const apiGet = vi.fn();
const apiPut = vi.fn();
vi.mock('@festie/shared/services/api', async () => {
  const actual = await vi.importActual<typeof import('@festie/shared/services/api')>('@festie/shared/services/api');
  return { ...actual, api: { get: (...a: unknown[]) => apiGet(...a), put: (...a: unknown[]) => apiPut(...a) } };
});
const mockAsk = vi.fn();
vi.mock('../../hooks/useReauthPrompt', () => ({ useReauthPrompt: () => ({ ask: mockAsk, reauthDialog: null }) }));
const mockStartLink = vi.fn();
vi.mock('../../lib/discord', () => ({ startDiscordLink: (...a: unknown[]) => mockStartLink(...a) }));
vi.mock('../auth/ProviderButtons', () => ({
  default: ({ mode, only, onDiscord }: { mode: string; only?: string[]; onDiscord?: () => void }) => (
    <div>
      <span>{`buttons-${mode}-${only?.join(',')}`}</span>
      <button onClick={onDiscord}>Link Discord</button>
    </div>
  ),
}));
vi.mock('@festie/shared/services/admin', () => ({ withReauth: (run: () => Promise<unknown>) => run() }));
vi.mock('@festie/shared/stores/authStore', () => ({
  useAuthStore: (selector: (s: Record<string, unknown>) => unknown) => selector({ user: { username: 'alice', email: 'a@x.co' } }),
}));
const mockToast = vi.fn();
vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast: mockToast }) }));

import SignInMethodsSection from './SignInMethodsSection';

const google = { provider: 'google', email: 'a@gmail.com', isPrivateEmail: false, createdAt: '2026-11-01' };
const discord = { provider: 'discord', email: 'a@discord.test', isPrivateEmail: false, createdAt: '2026-12-01' };

beforeEach(() => {
  vi.clearAllMocks();
  useUIStore.setState({ offlineMode: false });
  apiGet.mockResolvedValue({ enabled: false });
  apiPut.mockImplementation(async (_p: string, body: { enabled: boolean }) => ({ enabled: body.enabled }));
});

describe('SignInMethodsSection with Discord', () => {
  it('offers Link Discord when it is not linked, and hides the share row', async () => {
    mockList.mockResolvedValue({ hasPassword: true, identities: [google] });
    renderWithQueryClient(<SignInMethodsSection />);
    expect(await screen.findByText('buttons-link-discord')).toBeInTheDocument();
    expect(screen.getByText('Linking gives you the festie role in party favors.')).toBeInTheDocument();
    expect(screen.queryByText('Share my picks in Discord')).not.toBeInTheDocument();
    expect(apiGet).not.toHaveBeenCalled();
  });

  it('Link Discord runs the link flow with the re-auth prompt', async () => {
    mockList.mockResolvedValue({ hasPassword: true, identities: [google] });
    mockStartLink.mockResolvedValue(true);
    renderWithQueryClient(<SignInMethodsSection />);
    await userEvent.click(await screen.findByRole('button', { name: 'Link Discord' }));
    expect(mockStartLink).toHaveBeenCalledWith(mockAsk);
  });

  it('shows the share row with help text only when Discord is linked, and loads the setting', async () => {
    mockList.mockResolvedValue({ hasPassword: true, identities: [discord] });
    renderWithQueryClient(<SignInMethodsSection />);
    expect(await screen.findByText('Share my picks in Discord')).toBeInTheDocument();
    expect(screen.getByText(/Anyone in the party favors Discord server who linked Discord in Festie/)).toBeInTheDocument();
    await waitFor(() => expect(apiGet).toHaveBeenCalledWith('/account/discord-sharing'));
    expect(screen.getByRole('switch', { name: 'Share my picks in Discord' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByText('Linking gives you the festie role in party favors.')).not.toBeInTheDocument();
  });

  it('turning the switch on PUTs enabled=true', async () => {
    mockList.mockResolvedValue({ hasPassword: true, identities: [discord] });
    renderWithQueryClient(<SignInMethodsSection />);
    const toggle = await screen.findByRole('switch');
    await waitFor(() => expect(toggle).toBeEnabled());
    await userEvent.click(toggle);
    expect(apiPut).toHaveBeenCalledWith('/account/discord-sharing', { enabled: true, copyVersion: DISCORD_CONSENT_VERSION });
    await waitFor(() => expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true'));
  });

  it('reports a failed save and leaves the switch off', async () => {
    mockList.mockResolvedValue({ hasPassword: true, identities: [discord] });
    apiPut.mockRejectedValue(new Error('nope'));
    renderWithQueryClient(<SignInMethodsSection />);
    const toggle = await screen.findByRole('switch');
    await waitFor(() => expect(toggle).toBeEnabled());
    await userEvent.click(toggle);
    await waitFor(() => expect(mockToast).toHaveBeenCalledWith(expect.any(String), 'error'));
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'false');
  });

  it('explains a failed sharing load and retries it, instead of leaving a dead switch', async () => {
    mockList.mockResolvedValue({ hasPassword: true, identities: [discord] });
    apiGet.mockRejectedValueOnce(new Error('503'));
    renderWithQueryClient(<SignInMethodsSection />);
    expect(await screen.findByText("Couldn't load this setting.")).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    apiGet.mockResolvedValue({ enabled: true });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true'));
    expect(screen.queryByText("Couldn't load this setting.")).not.toBeInTheDocument();
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useAuthStore } from '@festie/shared';
import { DISCORD_COPY } from '@festie/shared/constants/discordCopy';
import { api, ApiClientError } from '@festie/shared/services/api';
import { renderWithQueryClient } from '../test-utils';

const mockNavigate = vi.fn().mockResolvedValue(undefined);
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mockNavigate,
  Link: ({ to, children, onClick, reloadDocument }: { to: string; children: React.ReactNode; onClick?: () => void; reloadDocument?: boolean }) => (
    <a href={to} data-page-load={reloadDocument} onClick={(e) => { e.preventDefault(); onClick?.(); }}>{children}</a>
  ),
}));
let signedIn = false;
vi.mock('./auth-guard', () => ({ authReady: () => Promise.resolve(), isAuthenticated: () => signedIn }));
const mockProviders = vi.fn();
vi.mock('@festie/shared/services/oauth', () => ({ getProviders: () => mockProviders() }));
const mockGo = vi.fn();
const mockStartLink = vi.fn();
vi.mock('../lib/discord', () => ({
  goToDiscord: (...a: unknown[]) => mockGo(...a),
  startDiscordLink: (...a: unknown[]) => mockStartLink(...a),
}));
const mockIdentities = vi.fn();
vi.mock('../hooks/useIdentities', () => ({ useIdentities: () => mockIdentities() }));
vi.mock('../hooks/useReauthPrompt', () => ({ useReauthPrompt: () => ({ ask: vi.fn(), reauthDialog: null }) }));
vi.mock('../components/layout/RouteErrorBoundary', () => ({
  RenderErrorBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import { DiscordLinkPage, DiscordSigninPage } from './discord-entry';

const mockCheckSession = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  signedIn = false;
  mockProviders.mockResolvedValue({ google: null, apple: null, discord: {} });
  mockCheckSession.mockResolvedValue(true);
  useAuthStore.setState({ sessionChecked: true, checkSession: mockCheckSession });
});

describe('/discord/signin', () => {
  it('starts the login flow for a signed-out visitor', async () => {
    renderWithQueryClient(<DiscordSigninPage />);
    await waitFor(() => expect(mockGo).toHaveBeenCalledWith('login'));
    expect(mockGo).toHaveBeenCalledTimes(1);
  });

  it('shows a friendly message, and never navigates, while Discord is off', async () => {
    mockProviders.mockResolvedValue({ google: null, apple: null, discord: null });
    renderWithQueryClient(<DiscordSigninPage />);
    expect(await screen.findByText(/Discord sign-in is not available yet/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to sign in' })).toHaveAttribute('href', '/login');
    expect(mockGo).not.toHaveBeenCalled();
  });

  it('treats an older server with no discord key as off', async () => {
    mockProviders.mockResolvedValue({ google: null, apple: null });
    renderWithQueryClient(<DiscordSigninPage />);
    expect(await screen.findByText(/Discord sign-in is not available yet/)).toBeInTheDocument();
    expect(mockGo).not.toHaveBeenCalled();
  });

  it('waits for the providers answer before starting Discord', async () => {
    let resolve: (v: unknown) => void = () => {};
    mockProviders.mockReturnValue(new Promise((r) => (resolve = r)));
    renderWithQueryClient(<DiscordSigninPage />);
    await screen.findByText('Taking you to Discord…');
    expect(mockGo).not.toHaveBeenCalled();
    resolve({ google: null, apple: null, discord: {} });
    await waitFor(() => expect(mockGo).toHaveBeenCalledWith('login'));
  });

  it('offers a retry when the providers call fails, then starts once it works', async () => {
    mockProviders.mockRejectedValueOnce(new Error('offline'));
    renderWithQueryClient(<DiscordSigninPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(mockGo).toHaveBeenCalledWith('login'));
    expect(mockGo).toHaveBeenCalledTimes(1);
  });

  it('probes the session of a persisted user and starts Discord when the cookie is dead', async () => {
    signedIn = true;
    useAuthStore.setState({ sessionChecked: false });
    mockCheckSession.mockImplementation(async () => {
      signedIn = false;
      return false;
    });
    renderWithQueryClient(<DiscordSigninPage />);
    await waitFor(() => expect(mockGo).toHaveBeenCalledWith('login'));
    expect(mockCheckSession).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("You're signed in")).not.toBeInTheDocument();
  });

  it("says You're signed in, and does not start Discord, for a signed-in user", async () => {
    signedIn = true;
    renderWithQueryClient(<DiscordSigninPage />);
    expect(await screen.findByText("You're signed in")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Festie' })).toHaveAttribute('href', '/cards');
    expect(mockGo).not.toHaveBeenCalled();
  });
});

describe('/discord/link', () => {
  beforeEach(() => {
    signedIn = true;
  });

  it('shows a friendly message, and does not start or offer the link button, while Discord is off', async () => {
    mockProviders.mockResolvedValue({ google: null, apple: null, discord: null });
    mockIdentities.mockReturnValue({ data: { hasPassword: true, identities: [] } });
    renderWithQueryClient(<DiscordLinkPage />);
    expect(await screen.findByText(/Discord sign-in is not available yet/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Link Discord' })).not.toBeInTheDocument();
    expect(mockStartLink).not.toHaveBeenCalled();
  });

  it('discloses the festie role next to the Link Discord button', async () => {
    mockIdentities.mockReturnValue({ data: { hasPassword: true, identities: [] } });
    renderWithQueryClient(<DiscordLinkPage />);
    const button = await screen.findByRole('button', { name: 'Link Discord' });
    const notice = screen.getByText('Linking gives you the festie role in party favors.');
    expect(notice.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('sends a persisted user with a dead session to sign in instead of failing with 401s', async () => {
    useAuthStore.setState({ sessionChecked: false });
    mockCheckSession.mockImplementation(async () => {
      signedIn = false;
      return false;
    });
    mockIdentities.mockReturnValue({ data: { hasPassword: true, identities: [] } });
    renderWithQueryClient(<DiscordLinkPage />);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: '/login', search: { next: '/discord/link' }, replace: true }));
    expect(mockStartLink).not.toHaveBeenCalled();
  });

  it('offers a retry when the providers call fails, never starts, then links once it works', async () => {
    mockProviders.mockRejectedValueOnce(new Error('offline'));
    mockIdentities.mockReturnValue({ data: { hasPassword: true, identities: [] } });
    mockStartLink.mockResolvedValue(true);
    renderWithQueryClient(<DiscordLinkPage />);
    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.queryByRole('button', { name: 'Link Discord' })).not.toBeInTheDocument();
    expect(mockStartLink).not.toHaveBeenCalled();
    await userEvent.click(retry);
    await waitFor(() => expect(mockStartLink).toHaveBeenCalledTimes(1));
  });

  it('keeps the Link button disabled and starts nothing while the session probe runs', async () => {
    useAuthStore.setState({ sessionChecked: false });
    let finish: (v: boolean) => void = () => {};
    mockCheckSession.mockReturnValue(new Promise<boolean>((r) => (finish = r)));
    mockIdentities.mockReturnValue({ data: { hasPassword: true, identities: [] } });
    mockStartLink.mockResolvedValue(true);
    renderWithQueryClient(<DiscordLinkPage />);
    const button = await screen.findByRole('button', { name: 'Link Discord' });
    await waitFor(() => expect(mockProviders).toHaveBeenCalled());
    expect(button).toBeDisabled();
    expect(mockStartLink).not.toHaveBeenCalled();
    finish(true);
    await waitFor(() => expect(mockStartLink).toHaveBeenCalledTimes(1));
  });

  it('starts the link flow once the sign-in methods load', async () => {
    mockIdentities.mockReturnValue({ data: { hasPassword: true, identities: [] } });
    mockStartLink.mockResolvedValue(true);
    renderWithQueryClient(<DiscordLinkPage />);
    await waitFor(() => expect(mockStartLink).toHaveBeenCalledTimes(1));
  });

  it('offers a retry button after the user cancels the prompt', async () => {
    mockIdentities.mockReturnValue({ data: { hasPassword: true, identities: [] } });
    mockStartLink.mockResolvedValue(false);
    renderWithQueryClient(<DiscordLinkPage />);
    await waitFor(() => expect(mockStartLink).toHaveBeenCalledTimes(1));
    await userEvent.click(await screen.findByRole('button', { name: 'Link Discord' }));
    expect(mockStartLink).toHaveBeenCalledTimes(2);
  });

  it('says why the link failed, tries again with the same button, and leaves a way out', async () => {
    mockIdentities.mockReturnValue({ data: { hasPassword: true, identities: [] } });
    mockStartLink.mockRejectedValueOnce(new ApiClientError('', 400, 'X'));
    renderWithQueryClient(<DiscordLinkPage />);
    expect(await screen.findByRole('heading', { level: 1, name: DISCORD_COPY.failedTitle })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Try again in a moment.');
    expect(screen.getByRole('link', { name: 'Not now' })).toHaveAttribute('href', '/account');
    mockStartLink.mockResolvedValue(false);
    const retry = screen.getByRole('button', { name: 'Try again' });
    await userEvent.click(retry);
    expect(mockStartLink).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Link Discord' })).toBe(retry);
    expect(retry).toHaveFocus();
  });

  it.each(['Not now', 'another way out', 'nothing'])('goes to Discord after a slow link ticket only when the visitor is still here: %s', async (way) => {
    const real = await vi.importActual<typeof import('../lib/discord')>('../lib/discord');
    mockStartLink.mockImplementation(real.startDiscordLink);
    let answer: (v: unknown) => void = () => {};
    const post = vi.spyOn(api, 'post').mockReturnValue(new Promise((r) => (answer = r)));
    mockIdentities.mockReturnValue({ data: { hasPassword: true, identities: [] } });
    const { unmount } = renderWithQueryClient(<DiscordLinkPage />);
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    if (way === 'Not now') await userEvent.click(screen.getByRole('link', { name: 'Not now' }));
    if (way === 'another way out') unmount();
    await act(async () => answer({}));
    // startDiscordLink answers true only right after it sent the page to Discord; jsdom does not let a test watch location.assign.
    expect(await (mockStartLink.mock.results[0]!.value as Promise<boolean>)).toBe(way === 'nothing');
    post.mockRestore();
  });

  it('"Not now" is a real page load, which also replaces a load of Discord that already started', async () => {
    mockIdentities.mockReturnValue({ data: { hasPassword: true, identities: [] } });
    mockStartLink.mockResolvedValue(true);
    renderWithQueryClient(<DiscordLinkPage />);
    await waitFor(() => expect(mockStartLink).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('link', { name: 'Not now' })).toHaveAttribute('data-page-load', 'true');
  });

  it('does not start when Discord is already linked', async () => {
    mockIdentities.mockReturnValue({ data: { hasPassword: true, identities: [{ provider: 'discord' }] } });
    renderWithQueryClient(<DiscordLinkPage />);
    expect(await screen.findByText('Discord is already linked to your account.')).toBeInTheDocument();
    expect(mockStartLink).not.toHaveBeenCalled();
  });
});

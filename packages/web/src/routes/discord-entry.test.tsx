import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithQueryClient } from '../test-utils';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => <a href={to}>{children}</a>,
}));
let signedIn = false;
vi.mock('./auth-guard', () => ({ authReady: () => Promise.resolve(), isAuthenticated: () => signedIn }));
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

beforeEach(() => {
  vi.clearAllMocks();
  signedIn = false;
});

describe('/discord/signin', () => {
  it('starts the login flow for a signed-out visitor', async () => {
    renderWithQueryClient(<DiscordSigninPage />);
    await waitFor(() => expect(mockGo).toHaveBeenCalledWith('login'));
    expect(mockGo).toHaveBeenCalledTimes(1);
  });

  it("says You're signed in, and does not start Discord, for a signed-in user", async () => {
    signedIn = true;
    renderWithQueryClient(<DiscordSigninPage />);
    expect(await screen.findByText("You're signed in")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Festie' })).toHaveAttribute('href', '/cards');
    expect(mockGo).not.toHaveBeenCalled();
  });
});

describe('/discord/link', () => {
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

  it('does not start when Discord is already linked', async () => {
    mockIdentities.mockReturnValue({ data: { hasPassword: true, identities: [{ provider: 'discord' }] } });
    renderWithQueryClient(<DiscordLinkPage />);
    expect(await screen.findByText('Discord is already linked to your account.')).toBeInTheDocument();
    expect(mockStartLink).not.toHaveBeenCalled();
  });
});

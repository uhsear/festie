import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithQueryClient } from '../test-utils';

const mockNavigate = vi.fn().mockResolvedValue(undefined);
let mockSearch: { code?: string; next?: string; popup?: true };
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mockNavigate,
  useSearch: () => mockSearch,
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => <a href={to}>{children}</a>,
}));

const handOffReauthCode = vi.fn(() => true);
let pendingFresh = false;
vi.mock('../lib/discord', () => ({
  DISCORD_POPUP_MESSAGE: 'festie:discord-code',
  hasFreshPendingReauth: () => pendingFresh,
  handOffReauthCode: (...a: unknown[]) => (handOffReauthCode as (...x: unknown[]) => boolean)(...a),
}));

const redeemDiscord = vi.fn();
vi.mock('@festie/shared', () => ({ useAuthStore: { getState: () => ({ redeemDiscord }) } }));
const redeemDiscordCode = vi.fn();
vi.mock('@festie/shared/services/oauth', () => ({ redeemDiscordCode: (...a: unknown[]) => redeemDiscordCode(...a) }));

let signedIn = false;
vi.mock('./auth-guard', () => ({ authReady: () => Promise.resolve(), isAuthenticated: () => signedIn }));

const mockHandoff = vi.hoisted(() => ({ startSignedInHandoff: vi.fn() }));
vi.mock('../hooks/useFestivalLoader', () => mockHandoff);

const mockToast = vi.fn();
vi.mock('../lib/toastContext', () => ({ useToast: () => ({ toast: mockToast }) }));
vi.mock('../components/layout/RouteErrorBoundary', () => ({
  RenderErrorBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const setEnabled = vi.fn();
vi.mock('../hooks/useDiscordSharing', () => ({ useDiscordSharing: () => ({ setEnabled, saving: false, query: {} }) }));

import LoginDiscordPage from './login-discord';
import { DISCORD_COPY } from '@festie/shared/constants/discordCopy';
import { ApiClientError } from '@festie/shared/services/api';

const CODE = 'c'.repeat(43);

function visit(search: { code?: string; next?: string; popup?: true }) {
  mockSearch = search;
  const qs = new URLSearchParams(search as Record<string, string>).toString();
  window.history.replaceState(null, '', `/login/discord?${qs}`);
  return renderWithQueryClient(<LoginDiscordPage />);
}

describe('/login/discord', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    signedIn = false;
    pendingFresh = false;
    handOffReauthCode.mockReturnValue(true);
    setEnabled.mockResolvedValue({ enabled: true });
  });
  afterEach(() => {
    Object.defineProperty(window, 'opener', { value: null, configurable: true });
    vi.restoreAllMocks();
  });

  it('removes the code from the address bar, redeems it and goes to next', async () => {
    redeemDiscord.mockResolvedValue({ status: 'signed-in', reactivated: false });
    visit({ code: CODE, next: '/crew' });
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ href: '/crew' }));
    expect(redeemDiscord).toHaveBeenCalledTimes(1);
    expect(redeemDiscord).toHaveBeenCalledWith(CODE);
    expect(window.location.search).not.toContain('code=');
    expect(window.location.search).toContain('next=');
  });

  it('starts the festival and crew handoff once the code is redeemed, before it navigates', async () => {
    redeemDiscord.mockResolvedValue({ status: 'signed-in', reactivated: false });
    const order: string[] = [];
    mockHandoff.startSignedInHandoff.mockImplementationOnce(() => order.push('handoff'));
    mockNavigate.mockImplementationOnce(async () => {
      order.push('navigate');
    });
    visit({ code: CODE });
    await waitFor(() => expect(order).toEqual(['handoff', 'navigate']));
  });

  it('does not start the handoff for a new user, a failed redeem or a linking session', async () => {
    redeemDiscord.mockResolvedValue({ status: 'needs-signup', signupToken: 's'.repeat(30), suggestedUsername: 'a', email: null, name: 'A' });
    visit({ code: CODE });
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    redeemDiscord.mockRejectedValue(new ApiClientError('Nope', 400, 'X'));
    visit({ code: CODE });
    await screen.findByRole('alert');
    expect(mockHandoff.startSignedInHandoff).not.toHaveBeenCalled();
  });

  it('goes to /cards without a next and re-checks next with safeReturnPath', async () => {
    redeemDiscord.mockResolvedValue({ status: 'signed-in', reactivated: false });
    visit({ code: CODE });
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: '/cards' }));
    mockNavigate.mockClear();
    redeemDiscord.mockResolvedValue({ status: 'signed-in', reactivated: false });
    visit({ code: CODE, next: 'https://evil.example/' });
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: '/cards' }));
  });

  it('sends a new user to finish sign-up with the suggested username, in router state', async () => {
    const payload = { status: 'needs-signup', signupToken: 's'.repeat(30), suggestedUsername: 'ada_d', email: 'a@b.co', name: 'Ada' };
    redeemDiscord.mockResolvedValue(payload);
    visit({ code: CODE });
    await waitFor(() =>
      expect(mockNavigate).toHaveBeenCalledWith({
        to: '/signup/finish',
        state: { ...payload, next: undefined, provider: 'discord' },
        replace: true,
      }),
    );
  });

  it('shows the server message for a 409 and links back to sign-in', async () => {
    redeemDiscord.mockRejectedValue(new ApiClientError('An account already uses this email.', 409, 'IDENTITY_EMAIL_IN_USE'));
    visit({ code: CODE });
    expect(await screen.findByRole('alert')).toHaveTextContent('An account already uses this email.');
    expect(screen.getByRole('link', { name: 'Back to sign in' })).toBeInTheDocument();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('shows an error and redeems nothing when the code is missing', async () => {
    visit({});
    expect(await screen.findByRole('alert')).toHaveTextContent('not valid');
    expect(redeemDiscord).not.toHaveBeenCalled();
    expect(redeemDiscordCode).not.toHaveBeenCalled();
  });

  it('tries again through the page that asks whether Discord is on, and a signed-in user goes on to link', async () => {
    redeemDiscord.mockRejectedValue(new ApiClientError('Nope', 400, 'X'));
    const first = visit({ code: CODE });
    expect(await screen.findByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/discord/signin');
    expect(screen.getByRole('heading', { level: 1, name: DISCORD_COPY.failedTitle })).toBeInTheDocument();
    first.unmount();
    signedIn = true;
    redeemDiscordCode.mockRejectedValue(new ApiClientError('Nope', 409, 'X'));
    visit({ code: CODE });
    expect(await screen.findByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/discord/link');
    expect(screen.getByRole('link', { name: 'Not now' })).toHaveAttribute('href', '/account');
    expect(screen.queryByRole('link', { name: 'Back to sign in' })).not.toBeInTheDocument();
  });

  it('in a reauth popup, posts the code to the opener at its own origin and closes without redeeming', async () => {
    const postMessage = vi.fn();
    Object.defineProperty(window, 'opener', { value: { postMessage, location: { origin: window.location.origin } }, configurable: true });
    const close = vi.spyOn(window, 'close').mockImplementation(() => {});
    visit({ code: CODE });
    await waitFor(() => expect(postMessage).toHaveBeenCalledWith({ type: 'festie:discord-code', code: CODE }, window.location.origin));
    expect(close).toHaveBeenCalled();
    expect(redeemDiscord).not.toHaveBeenCalled();
    expect(redeemDiscordCode).not.toHaveBeenCalled();
    expect(await screen.findByText(/You can close this window/)).toBeInTheDocument();
  });

  it('without an opener but with a fresh pending marker, hands the code to the waiting page and redeems nothing', async () => {
    pendingFresh = true;
    signedIn = true;
    const close = vi.spyOn(window, 'close').mockImplementation(() => {});
    visit({ code: CODE, popup: true });
    await waitFor(() => expect(handOffReauthCode).toHaveBeenCalledWith(CODE));
    expect(close).toHaveBeenCalled();
    expect(redeemDiscord).not.toHaveBeenCalled();
    expect(redeemDiscordCode).not.toHaveBeenCalled();
    expect(await screen.findByText(/You can close this window/)).toBeInTheDocument();
  });

  it('with a fresh marker but no popup flag (a link or login landing), redeems its own code', async () => {
    pendingFresh = true;
    const close = vi.spyOn(window, 'close').mockImplementation(() => {});
    redeemDiscord.mockResolvedValue({ status: 'signed-in', reactivated: false });
    visit({ code: CODE });
    await waitFor(() => expect(redeemDiscord).toHaveBeenCalledWith(CODE));
    expect(handOffReauthCode).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });

  it('without an opener and without a marker, redeems the code as before', async () => {
    const close = vi.spyOn(window, 'close').mockImplementation(() => {});
    redeemDiscord.mockResolvedValue({ status: 'signed-in', reactivated: false });
    visit({ code: CODE });
    await waitFor(() => expect(redeemDiscord).toHaveBeenCalledWith(CODE));
    expect(handOffReauthCode).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });

  it('with a marker but no channel to send on, falls back to redeeming the code', async () => {
    pendingFresh = true;
    handOffReauthCode.mockReturnValue(false);
    redeemDiscord.mockResolvedValue({ status: 'signed-in', reactivated: false });
    visit({ code: CODE, popup: true });
    await waitFor(() => expect(redeemDiscord).toHaveBeenCalledWith(CODE));
  });

  it('treats a cross-origin opener as an ordinary visit: no postMessage, no close, redeems the code', async () => {
    const postMessage = vi.fn();
    const foreign = { postMessage };
    Object.defineProperty(foreign, 'location', {
      get() {
        throw new DOMException('Blocked a frame', 'SecurityError');
      },
    });
    Object.defineProperty(window, 'opener', { value: foreign, configurable: true });
    const close = vi.spyOn(window, 'close').mockImplementation(() => {});
    redeemDiscord.mockResolvedValue({ status: 'signed-in', reactivated: false });
    visit({ code: CODE });
    await waitFor(() => expect(redeemDiscord).toHaveBeenCalledWith(CODE));
    expect(postMessage).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });

  describe('link flow (signed in)', () => {
    beforeEach(() => {
      signedIn = true;
      redeemDiscordCode.mockResolvedValue({ status: 'linked', identity: { provider: 'discord' } });
    });

    it('redeems without the store action and asks for consent before leaving', async () => {
      visit({ code: CODE });
      expect(await screen.findByText('Let people in party favors compare your picks?')).toBeInTheDocument();
      expect(redeemDiscordCode).toHaveBeenCalledWith(CODE);
      expect(redeemDiscord).not.toHaveBeenCalled();
      expect(mockToast).toHaveBeenCalledWith('Discord linked', 'success');
      expect(mockNavigate).not.toHaveBeenCalled();
    });

    it('says "Discord linked" on the page behind the question, with no toast over its answers', async () => {
      visit({ code: CODE });
      await screen.findByRole('dialog');
      // The dialog hides the page behind it from the accessibility tree.
      expect(screen.getByRole('heading', { level: 1, name: 'Discord linked', hidden: true })).toBeInTheDocument();
      expect(mockToast).not.toHaveBeenCalled();
    });

    it('Allow turns sharing on, then goes to the account page', async () => {
      visit({ code: CODE });
      await userEvent.click(await screen.findByRole('button', { name: 'Allow' }));
      expect(setEnabled).toHaveBeenCalledWith(true);
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ href: '/account' }));
    });

    it("Don't allow leaves sharing off and goes on", async () => {
      visit({ code: CODE });
      await userEvent.click(await screen.findByRole('button', { name: "Don't allow" }));
      expect(setEnabled).not.toHaveBeenCalled();
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ href: '/account' }));
    });

    it('shows the server message and no consent dialog when the Discord account is linked elsewhere', async () => {
      redeemDiscordCode.mockRejectedValue(new ApiClientError('This Discord account is linked to another user.', 409, 'IDENTITY_LINKED_ELSEWHERE'));
      visit({ code: CODE });
      expect(await screen.findByRole('alert')).toHaveTextContent('linked to another user');
      expect(screen.queryByText('Let people in party favors compare your picks?')).not.toBeInTheDocument();
      expect(mockToast).not.toHaveBeenCalled();
    });

    describe('other answers while signed in', () => {
      let assign: ReturnType<typeof vi.fn>;
      beforeEach(() => {
        assign = vi.fn();
        vi.stubGlobal('location', { ...window.location, assign });
      });
      afterEach(() => vi.unstubAllGlobals());

      it('reauth-ok without an opener (COOP fallback) goes on to next or /account', async () => {
        redeemDiscordCode.mockResolvedValue({ status: 'reauth-ok' });
        visit({ code: CODE });
        await waitFor(() => expect(assign).toHaveBeenCalledWith('/account'));
      });

      it('signed-in while a session exists reloads to next or /cards', async () => {
        redeemDiscordCode.mockResolvedValue({ status: 'signed-in' });
        visit({ code: CODE, next: '/crew' });
        await waitFor(() => expect(assign).toHaveBeenCalledWith('/crew'));
      });
    });
  });
});

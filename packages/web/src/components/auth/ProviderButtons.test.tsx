import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithQueryClient } from '../../test-utils';

const mockNavigate = vi.fn().mockResolvedValue(undefined);
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => mockNavigate }));

const signInWithProvider = vi.fn();
vi.mock('@festie/shared', () => ({ useAuth: () => ({ signInWithProvider }) }));

const mockGetProviders = vi.fn();
vi.mock('@festie/shared/services/oauth', async () => {
  const actual = await vi.importActual<typeof import('@festie/shared/services/oauth')>('@festie/shared/services/oauth');
  return { ...actual, getProviders: () => mockGetProviders(), getNonce: () => Promise.resolve('nonce-1234567890abcdef') };
});

const mockHandoff = vi.hoisted(() => ({ startSignedInHandoff: vi.fn() }));
vi.mock('../../hooks/useFestivalLoader', () => mockHandoff);

const mockToast = vi.fn();
const mockLoadScript = vi.fn((_src: string) => Promise.resolve());
vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast: mockToast }) }));
vi.mock('../../lib/providerScripts', () => ({
  GOOGLE_GSI_SRC: 'g',
  APPLE_JS_SRC: 'a',
  loadScript: (src: string) => mockLoadScript(src),
}));

import ProviderButtons from './ProviderButtons';
import { ApiClientError } from '@festie/shared/services/api';

const NONCE = 'nonce-1234567890abcdef';
const google = { webClientId: 'g-client', iosClientId: null };
const apple = { servicesId: 'us.festie.web', redirectUri: 'https://festie.us/login' };
const win = window as unknown as Record<string, unknown>;

// The SDKs wait for the first sign of use; most tests start after it.
const interact = () => act(() => void window.dispatchEvent(new Event('pointerdown')));

function renderButtons(props: Partial<React.ComponentProps<typeof ProviderButtons>> = {}, { used = true } = {}) {
  const view = renderWithQueryClient(<ProviderButtons mode="signin" {...props} />);
  if (used) interact();
  return view;
}

let googleCallback: ((r: { credential: string }) => void) | undefined;
let googleInits = 0;
let appleSignIn: ReturnType<typeof vi.fn>;
let appleState = '';

beforeEach(() => {
  vi.clearAllMocks();
  googleCallback = undefined;
  googleInits = 0;
  appleState = '';
  appleSignIn = vi.fn();
  win.google = {
    accounts: {
      id: {
        initialize: (cfg: { callback: typeof googleCallback }) => {
          googleInits += 1;
          googleCallback = cfg.callback;
        },
        renderButton: vi.fn(),
      },
    },
  };
  win.AppleID = { auth: { init: (cfg: { state: string }) => (appleState = cfg.state), signIn: appleSignIn } };
});

afterEach(() => {
  delete win.google;
  delete win.AppleID;
});

describe('ProviderButtons SDK loading', () => {
  it('loads Apple at once but Google only after the visitor first uses the page', async () => {
    mockGetProviders.mockResolvedValue({ google, apple });
    renderButtons({}, { used: false });
    await screen.findByRole('button', { name: 'Continue with Apple' });
    expect(mockLoadScript).toHaveBeenCalledWith('a');
    expect(mockLoadScript).not.toHaveBeenCalledWith('g');
    await interact();
    await waitFor(() => expect(mockLoadScript).toHaveBeenCalledWith('g'));
  });

  it('loads Google at once when the page was reached by an in-app tap (sticky user activation)', async () => {
    Object.defineProperty(navigator, 'userActivation', { value: { hasBeenActive: true }, configurable: true });
    try {
      mockGetProviders.mockResolvedValue({ google, apple });
      renderButtons({}, { used: false });
      await waitFor(() => expect(mockLoadScript).toHaveBeenCalledWith('g'));
    } finally {
      delete (navigator as unknown as Record<string, unknown>).userActivation;
    }
  });

  it('loads Google after the idle delay when the visitor only reads', async () => {
    mockGetProviders.mockResolvedValue({ google, apple });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      renderButtons({}, { used: false });
      await act(() => vi.advanceTimersByTimeAsync(4999));
      expect(mockLoadScript).not.toHaveBeenCalledWith('g');
      await act(() => vi.advanceTimersByTimeAsync(1));
    } finally {
      vi.useRealTimers();
    }
    await waitFor(() => expect(mockLoadScript).toHaveBeenCalledWith('g'));
    expect(mockLoadScript).toHaveBeenCalledWith('a');
  });

  it('loads at once in link mode, where a tap already opened the dialog', async () => {
    mockGetProviders.mockResolvedValue({ google, apple });
    renderButtons({ mode: 'link', onCredential: vi.fn() }, { used: false });
    await waitFor(() => expect(mockLoadScript).toHaveBeenCalledWith('g'));
    expect(mockLoadScript).toHaveBeenCalledWith('a');
  });

  it('sizes the loading placeholder to the expected providers', () => {
    mockGetProviders.mockReturnValue(new Promise(() => {}));
    const { unmount } = renderButtons();
    expect(screen.getByTestId('provider-buttons-loading')).toHaveStyle({ height: '189px' });
    unmount();
    renderButtons({ only: ['google'] });
    expect(screen.getByTestId('provider-buttons-loading')).toHaveStyle({ height: '77px' });
  });
});

describe('ProviderButtons', () => {
  it('says social sign-in did not load and retries on demand', async () => {
    mockGetProviders.mockRejectedValueOnce(new Error('offline'));
    renderButtons();
    expect(await screen.findByText('Social sign-in did not load. Check your connection.')).toBeInTheDocument();
    mockGetProviders.mockResolvedValue({ google, apple: null });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByText('Social sign-in did not load. Check your connection.')).not.toBeInTheDocument());
  });

  it('renders nothing when no provider is configured', async () => {
    mockGetProviders.mockResolvedValue({ google: null, apple: null });
    const { container } = renderButtons();
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it('reserves height while the providers load, then collapses when none are configured', async () => {
    mockGetProviders.mockResolvedValue({ google: null, apple: null });
    renderButtons();
    expect(screen.getByTestId('provider-buttons-loading')).toHaveAttribute('aria-hidden', 'true');
    await waitFor(() => expect(screen.queryByTestId('provider-buttons-loading')).not.toBeInTheDocument());
  });

  it('sets color-scheme on the Google slot', async () => {
    mockGetProviders.mockResolvedValue({ google, apple });
    renderButtons();
    const slot = await screen.findByRole('group', { name: /google/i });
    expect(slot.style.colorScheme).toBe('dark');
    expect(slot).not.toHaveAttribute('hidden');
  });

  it('collapses the Google slot when the script never defines google', async () => {
    delete win.google;
    mockGetProviders.mockResolvedValue({ google, apple });
    renderButtons();
    const slot = await screen.findByRole('group', { name: /google/i, hidden: true });
    await waitFor(() => expect(slot).toHaveAttribute('hidden'));
  });

  it.each([
    [358, 358],
    [400, 400],
    // Google draws nothing wider than 400.
    [420, 400],
  ])('in a slot of %i px asks Google for a button of %i px', async (slot, width) => {
    const room = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(slot);
    const { renderButton } = (win.google as { accounts: { id: { renderButton: ReturnType<typeof vi.fn> } } }).accounts.id;
    mockGetProviders.mockResolvedValue({ google, apple });
    renderButtons();
    await waitFor(() => expect(renderButton).toHaveBeenCalledWith(expect.any(HTMLElement), expect.objectContaining({ width })));
    room.mockRestore();
  });

  it('posts the Google credential with its nonce', async () => {
    mockGetProviders.mockResolvedValue({ google, apple: null });
    signInWithProvider.mockResolvedValue({ status: 'signed-in', reactivated: false });
    renderButtons();
    await waitFor(() => expect(googleCallback).toBeDefined());
    googleCallback!({ credential: 'google-id-token-xxxxxxxxxx' });
    await waitFor(() =>
      expect(signInWithProvider).toHaveBeenCalledWith('google', { idToken: 'google-id-token-xxxxxxxxxx', nonce: NONCE }),
    );
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: '/cards' }));
  });

  it('posts code, name and nonce for Apple when state matches', async () => {
    mockGetProviders.mockResolvedValue({ google: null, apple });
    signInWithProvider.mockResolvedValue({ status: 'signed-in', reactivated: true });
    appleSignIn.mockImplementation(async () => ({
      authorization: { code: 'apple-code', id_token: 'apple-id-token-xxxxxxxxxx', state: appleState },
      user: { name: { firstName: 'Ada', lastName: 'Lovelace' } },
    }));
    renderButtons();
    await userEvent.click(await screen.findByRole('button', { name: 'Continue with Apple' }));
    await waitFor(() =>
      expect(signInWithProvider).toHaveBeenCalledWith('apple', {
        idToken: 'apple-id-token-xxxxxxxxxx',
        nonce: NONCE,
        authorizationCode: 'apple-code',
        redirectUri: apple.redirectUri,
        name: { givenName: 'Ada', familyName: 'Lovelace' },
      }),
    );
    expect(mockToast).toHaveBeenCalled();
  });

  it('posts nothing when the Apple state does not match', async () => {
    mockGetProviders.mockResolvedValue({ google: null, apple });
    appleSignIn.mockResolvedValue({ authorization: { code: 'c', id_token: 'apple-id-token-xxxxxxxxxx', state: 'other' } });
    renderButtons();
    await userEvent.click(await screen.findByRole('button', { name: 'Continue with Apple' }));
    await waitFor(() => expect(appleSignIn).toHaveBeenCalled());
    expect(signInWithProvider).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('navigates to finish-signup with the payload in router state on needs-signup', async () => {
    mockGetProviders.mockResolvedValue({ google, apple: null });
    const payload = { status: 'needs-signup', signupToken: 't', suggestedUsername: 'ada', email: 'a@b.co', name: 'Ada' };
    signInWithProvider.mockResolvedValue(payload);
    renderButtons();
    await waitFor(() => expect(googleCallback).toBeDefined());
    googleCallback!({ credential: 'google-id-token-xxxxxxxxxx' });
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: '/signup/finish', state: payload }));
  });

  it('shows the server message for a 409 IDENTITY_EMAIL_IN_USE', async () => {
    mockGetProviders.mockResolvedValue({ google, apple: null });
    signInWithProvider.mockRejectedValue(new ApiClientError('An account already uses this email.', 409, 'IDENTITY_EMAIL_IN_USE'));
    renderButtons();
    await waitFor(() => expect(googleCallback).toBeDefined());
    googleCallback!({ credential: 'google-id-token-xxxxxxxxxx' });
    expect(await screen.findByRole('alert')).toHaveTextContent('An account already uses this email.');
  });

  it('shows only the providers passed in `only`', async () => {
    mockGetProviders.mockResolvedValue({ google, apple });
    renderButtons({ mode: 'link', onCredential: vi.fn(), only: ['apple'] });
    expect(await screen.findByRole('button', { name: 'Link Apple' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Link Google')).toBeNull();
  });

  it('returns to `next` after sign-in and carries it to finish-signup', async () => {
    mockGetProviders.mockResolvedValue({ google, apple: null });
    signInWithProvider.mockResolvedValueOnce({ status: 'signed-in', reactivated: false });
    renderButtons({ next: '/join/abc' });
    await waitFor(() => expect(googleCallback).toBeDefined());
    googleCallback!({ credential: 'google-id-token-xxxxxxxxxx' });
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ href: '/join/abc' }));

    const payload = { status: 'needs-signup', signupToken: 't', suggestedUsername: 'ada', email: null, name: null };
    signInWithProvider.mockResolvedValueOnce(payload);
    await waitFor(() => expect(googleInits).toBe(2));
    googleCallback!({ credential: 'google-id-token-yyyyyyyyyy' });
    await waitFor(() =>
      expect(mockNavigate).toHaveBeenCalledWith({ to: '/signup/finish', state: { ...payload, next: '/join/abc' } }),
    );
  });

  it('starts the festival and crew handoff once a provider signs the visitor in, before it navigates', async () => {
    mockGetProviders.mockResolvedValue({ google, apple: null });
    signInWithProvider.mockResolvedValueOnce({ status: 'signed-in', reactivated: false });
    const order: string[] = [];
    mockHandoff.startSignedInHandoff.mockImplementationOnce(() => order.push('handoff'));
    mockNavigate.mockImplementationOnce(async () => {
      order.push('navigate');
    });
    renderButtons();
    await waitFor(() => expect(googleCallback).toBeDefined());
    googleCallback!({ credential: 'google-id-token-xxxxxxxxxx' });
    await waitFor(() => expect(order).toEqual(['handoff', 'navigate']));
  });

  it('does not start the handoff for a new user or a failed sign-in', async () => {
    mockGetProviders.mockResolvedValue({ google, apple: null });
    signInWithProvider.mockResolvedValueOnce({ status: 'needs-signup', signupToken: 't', suggestedUsername: 'ada', email: null, name: null });
    renderButtons();
    await waitFor(() => expect(googleCallback).toBeDefined());
    googleCallback!({ credential: 'google-id-token-xxxxxxxxxx' });
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(googleInits).toBe(2));
    signInWithProvider.mockRejectedValueOnce(new ApiClientError('Nope', 400, 'X'));
    googleCallback!({ credential: 'google-id-token-yyyyyyyyyy' });
    await screen.findByRole('alert');
    expect(mockHandoff.startSignedInHandoff).not.toHaveBeenCalled();
  });

  it('does not start the handoff when a signed-in visitor links a provider', async () => {
    mockGetProviders.mockResolvedValue({ google, apple: null });
    const link = vi.fn();
    renderButtons({ mode: 'link', onCredential: link });
    await waitFor(() => expect(googleCallback).toBeDefined());
    googleCallback!({ credential: 'google-id-token-zzzzzzzzzz' });
    await waitFor(() => expect(link).toHaveBeenCalled());
    expect(mockHandoff.startSignedInHandoff).not.toHaveBeenCalled();
  });

  it('gives the Google callback back to the page button when a newer one unmounts', async () => {
    mockGetProviders.mockResolvedValue({ google, apple: null });
    const pageLink = vi.fn();
    const dialogLink = vi.fn();
    renderButtons({ mode: 'link', onCredential: pageLink });
    await waitFor(() => expect(googleInits).toBe(1));
    const dialog = renderButtons({ mode: 'reauth', onCredential: dialogLink });
    await waitFor(() => expect(googleInits).toBe(2));
    dialog.unmount();
    await waitFor(() => expect(googleInits).toBe(3));
    googleCallback!({ credential: 'google-id-token-xxxxxxxxxx' });
    await waitFor(() => expect(pageLink).toHaveBeenCalledWith('google', expect.objectContaining({ idToken: 'google-id-token-xxxxxxxxxx' })));
    expect(dialogLink).not.toHaveBeenCalled();
  });

  it('labels the link buttons Link Google and Link Apple, not Continue with', async () => {
    mockGetProviders.mockResolvedValue({ google, apple });
    renderButtons({ mode: 'link', onCredential: vi.fn() });
    expect(await screen.findByRole('button', { name: 'Link Apple' })).toBeInTheDocument();
    expect(screen.getByLabelText('Link Google')).toBeInTheDocument();
    expect(screen.queryByText(/Continue with/)).toBeNull();
  });

  it('hides the Apple button without an error when its script is blocked', async () => {
    mockGetProviders.mockResolvedValue({ google: null, apple });
    mockLoadScript.mockImplementation((src: string) => (src === 'a' ? Promise.reject(new Error('blocked')) : Promise.resolve()));
    renderButtons();
    await waitFor(() => expect(mockLoadScript).toHaveBeenCalledWith('a'));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Continue with Apple' })).toBeNull());
    expect(screen.queryByRole('alert')).toBeNull();
    mockLoadScript.mockImplementation(() => Promise.resolve());
  });

  it('retries the provider list without submitting the sign-in form around it', async () => {
    mockGetProviders.mockRejectedValue(new Error('offline'));
    const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault());
    renderWithQueryClient(
      <form onSubmit={onSubmit}>
        <ProviderButtons mode="signin" />
      </form>,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(mockGetProviders).toHaveBeenCalledTimes(2));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('shows nothing when the Apple popup is closed', async () => {
    mockGetProviders.mockResolvedValue({ google: null, apple });
    appleSignIn.mockRejectedValue({ error: 'popup_closed_by_user' });
    renderButtons();
    await userEvent.click(await screen.findByRole('button', { name: 'Continue with Apple' }));
    await waitFor(() => expect(appleSignIn).toHaveBeenCalled());
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

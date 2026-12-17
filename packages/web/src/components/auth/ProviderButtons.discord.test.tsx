import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithQueryClient } from '../../test-utils';

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn() }));
vi.mock('@festie/shared', () => ({ useAuth: () => ({ signInWithProvider: vi.fn() }) }));
const mockGetProviders = vi.fn();
vi.mock('@festie/shared/services/oauth', async () => {
  const actual = await vi.importActual<typeof import('@festie/shared/services/oauth')>('@festie/shared/services/oauth');
  return { ...actual, getProviders: () => mockGetProviders(), getNonce: () => Promise.resolve('nonce-1234567890abcdef') };
});
vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('../../lib/providerScripts', () => ({ GOOGLE_GSI_SRC: 'g', APPLE_JS_SRC: 'a', loadScript: () => Promise.resolve() }));
const mockGoToDiscord = vi.fn();
vi.mock('../../lib/discord', () => ({ goToDiscord: (...a: unknown[]) => mockGoToDiscord(...a) }));

import ProviderButtons from './ProviderButtons';

const google = { webClientId: 'g-client', iosClientId: null };
const apple = { servicesId: 'us.festie.web', redirectUri: 'https://festie.us/login' };
const win = window as unknown as Record<string, unknown>;

beforeEach(() => {
  vi.clearAllMocks();
  win.google = { accounts: { id: { initialize: vi.fn(), renderButton: vi.fn() } } };
  win.AppleID = { auth: { init: vi.fn(), signIn: vi.fn() } };
});
afterEach(() => {
  delete win.google;
  delete win.AppleID;
});

describe('ProviderButtons with Discord', () => {
  it('orders the buttons Apple, Google, Discord', async () => {
    mockGetProviders.mockResolvedValue({ google, apple, discord: {} });
    renderWithQueryClient(<ProviderButtons mode="signin" />);
    const discordBtn = await screen.findByRole('button', { name: 'Continue with Discord' });
    const appleBtn = screen.getByRole('button', { name: 'Continue with Apple' });
    const googleSlot = screen.getByRole('group', { name: 'Continue with Google' });
    const before = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(before(appleBtn, googleSlot)).toBe(true);
    expect(before(googleSlot, discordBtn)).toBe(true);
  });

  it.each([
    ['null', { google, apple, discord: null }],
    ['missing (an older server)', { google, apple }],
  ])('does not render Discord when the field is %s', async (_name, cfg) => {
    mockGetProviders.mockResolvedValue(cfg);
    renderWithQueryClient(<ProviderButtons mode="signin" />);
    await screen.findByRole('button', { name: 'Continue with Apple' });
    expect(screen.queryByRole('button', { name: /Discord/ })).not.toBeInTheDocument();
  });

  it('shows Discord alone when only Discord is configured', async () => {
    mockGetProviders.mockResolvedValue({ google: null, apple: null, discord: {} });
    renderWithQueryClient(<ProviderButtons mode="signin" />);
    expect(await screen.findByRole('button', { name: 'Continue with Discord' })).toBeInTheDocument();
  });

  it('starts the login flow, keeping next', async () => {
    mockGetProviders.mockResolvedValue({ google: null, apple: null, discord: {} });
    renderWithQueryClient(<ProviderButtons mode="signin" next="/join/abc" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Continue with Discord' }));
    expect(mockGoToDiscord).toHaveBeenCalledWith('login', '/join/abc');
  });

  it('calls onDiscord instead of starting a login in link mode, and labels it Link Discord', async () => {
    mockGetProviders.mockResolvedValue({ google: null, apple: null, discord: {} });
    const onDiscord = vi.fn().mockResolvedValue(undefined);
    renderWithQueryClient(<ProviderButtons mode="link" only={['discord']} onDiscord={onDiscord} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Link Discord' }));
    expect(onDiscord).toHaveBeenCalledTimes(1);
    expect(mockGoToDiscord).not.toHaveBeenCalled();
  });

  it('shows an error when onDiscord fails, such as a blocked popup', async () => {
    mockGetProviders.mockResolvedValue({ google: null, apple: null, discord: {} });
    renderWithQueryClient(<ProviderButtons mode="reauth" only={['discord']} onDiscord={() => Promise.reject(new Error('Popup blocked'))} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Continue with Discord' }));
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
  });
});

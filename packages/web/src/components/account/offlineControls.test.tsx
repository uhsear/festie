import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ACCOUNT_COPY, AVATAR_COPY, DATA_COPY, MODERATION_COPY, PRIVACY_COPY, PROVIDER_COPY } from '@festie/shared/constants';
import { DISCORD_COPY } from '@festie/shared/constants/discordCopy';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { useModerationStore } from '@festie/shared/stores/moderationStore';
import { useCrewStore } from '@festie/shared/stores/crewStore';
import { renderWithQueryClient } from '../../test-utils';

const authState = {
  user: { id: 'u1', name: 'Ada', username: 'ada', email: 'ada@x.us', emailVerified: false, avatarUrl: 'https://x/y.png' },
};
vi.mock('@festie/shared/stores/authStore', () => ({
  useAuthStore: (selector: (s: typeof authState) => unknown) => selector(authState),
  ACCOUNT_DELETION_EXPLAINER: 'explainer',
}));
vi.mock('@festie/shared/services/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@festie/shared/services/api')>();
  return { ...original, api: { ...original.api, get: async () => ({ enabled: false }) } };
});
vi.mock('@festie/shared/services/oauth', () => ({ getProviders: async () => ({}) }));
vi.mock('@festie/shared/services/sharing', () => ({ fetchSharingStatus: async () => ({ statusLocations: [] }) }));
vi.mock('@festie/shared/hooks', () => ({
  useSignedInDevices: () => ({ devices: [{ id: 's1', current: true }, { id: 's2', current: false }], loading: false, error: null }),
  deviceTitle: () => 'Phone',
  deviceSubtitle: () => '',
}));
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn() }));
vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast: vi.fn(), toastError: vi.fn() }) }));
const identities = [
  { provider: 'google', email: 'a@gmail.com' },
  { provider: 'discord', email: 'a@x.us' },
];
let hasPassword = true;
vi.mock('../../hooks/useIdentities', () => ({
  useIdentities: () => ({ data: { hasPassword, identities }, isError: false, refetch: vi.fn() }),
}));
vi.mock('../../hooks/useReauthPrompt', () => ({ useReauthPrompt: () => ({ ask: vi.fn(), reauthDialog: null }) }));

import AccountIdentityCard from './AccountIdentityCard';
import DangerZone from './DangerZone';
import DataExportSection from './DataExportSection';
import DevicesSection from './DevicesSection';
import EmailSection from './EmailSection';
import PasswordSection from './PasswordSection';
import PaymentHandlesSection from './PaymentHandlesSection';
import PrivacySection from './PrivacySection';
import ProfileSection from './ProfileSection';
import PublicScheduleSection from './PublicScheduleSection';
import SignInMethodsSection from './SignInMethodsSection';

async function expectOffWithNote(name: string, role: 'button' | 'switch' = 'button') {
  const control = await screen.findByRole(role, { name });
  expect(control).toBeDisabled();
  expect(control.getAttribute('aria-describedby')?.split(' ')).toContain(ACCOUNT_COPY.offlineNoteId);
}

beforeEach(() => {
  hasPassword = true;
  useUIStore.setState({ offlineMode: true, verificationSent: null });
  useCrewStore.setState({ crews: [], loadCrews: vi.fn().mockResolvedValue(undefined) });
  useModerationStore.setState({
    load: vi.fn().mockResolvedValue(undefined),
    blockedUsers: [{ userId: 'u2', username: 'bob', name: 'Bob' }] as never,
    loaded: true,
  });
});

describe('account controls that are off while offline point at the offline note', () => {
  it.each([
    ['identity card', <AccountIdentityCard />, [AVATAR_COPY.change, AVATAR_COPY.remove]],
    ['data export', <DataExportSection />, [DATA_COPY.button]],
    ['devices', <DevicesSection />, [`${ACCOUNT_COPY.signOutDevice} Phone`, ACCOUNT_COPY.signOutOthers]],
    ['email', <EmailSection />, [ACCOUNT_COPY.verifySendA11y, ACCOUNT_COPY.emailChange]],
    ['password', <PasswordSection />, [ACCOUNT_COPY.updatePassword]],
    ['payment handles', <PaymentHandlesSection />, ['Save']],
    ['profile', <ProfileSection user={authState.user} />, [ACCOUNT_COPY.save]],
    ['privacy', <PrivacySection />, [PRIVACY_COPY.stopButton, `${MODERATION_COPY.unblockAction} Bob`]],
    ['public schedule', <PublicScheduleSection />, [PRIVACY_COPY.resetLinks.button]],
    ['sign-in methods', <SignInMethodsSection />, [`${PROVIDER_COPY.unlink} Google`]],
  ])('%s', async (_section, ui, names) => {
    renderWithQueryClient(ui);
    for (const name of names) await expectOffWithNote(name);
  });

  it('delete account', async () => {
    renderWithQueryClient(<DangerZone />);
    await userEvent.click(screen.getByRole('button', { name: ACCOUNT_COPY.deleteButton }));
    await expectOffWithNote(DATA_COPY.downloadFirst);
    await expectOffWithNote(ACCOUNT_COPY.deleteConfirm);
  });

  it('public schedule switch', async () => {
    renderWithQueryClient(<PublicScheduleSection />);
    await expectOffWithNote(PRIVACY_COPY.publicPage.label, 'switch');
  });

  it('set password, for a provider-only account', async () => {
    hasPassword = false;
    renderWithQueryClient(<SignInMethodsSection />);
    await expectOffWithNote(PROVIDER_COPY.setPassword);
  });

  it('Discord share switch', async () => {
    renderWithQueryClient(<SignInMethodsSection />);
    await expectOffWithNote(DISCORD_COPY.shareRowLabel, 'switch');
  });
});

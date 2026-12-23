import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound } from 'lucide-react';
import { ACCOUNT_COPY, PROVIDER_COPY } from '@festie/shared/constants';
import { DISCORD_COPY } from '@festie/shared/constants/discordCopy';
import { PASSWORD_RULES } from '@festie/shared/utils';
import { validateNewPassword } from '@festie/shared/utils/authValidation';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { withReauth } from '@festie/shared/services/admin';
import { getProviders, linkIdentity, setPassword, unlinkIdentity } from '@festie/shared/services/oauth';
import { useAuthStore } from '@festie/shared/stores/authStore';
import { useUIStore } from '@festie/shared/stores/uiStore';
import type { ProviderCredentialBody, ProviderName } from '@festie/shared/types';
import { useToast } from '../../lib/toastContext';
import { useIdentities } from '../../hooks/useIdentities';
import { useReauthPrompt } from '../../hooks/useReauthPrompt';
import { SHARING_STATUS_KEY, useDiscordSharing } from '../../hooks/useDiscordSharing';
import { startDiscordLink } from '../../lib/discord';
import ProviderButtons from '../auth/ProviderButtons';
import Button from '../ui/Button';
import ConfirmDialog from '../ui/ConfirmDialog';
import Input from '../ui/Input';
import Switch from '../ui/Switch';
import { Card } from '../ui/Card';

// Local, not in DISCORD_COPY: the web festie-shared chunk has no byte budget left.
const SHARING_LOAD_FAILED = "Couldn't load this setting.";

/** Lists Password, Google, Apple and Discord with Link or Unlink, and lets a provider-only user set a password. */
export default function SignInMethodsSection() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const offlineMode = useUIStore((s) => s.offlineMode);
  const { data, refetch, isError } = useIdentities();
  const { data: cfg } = useQuery({ queryKey: ['auth', 'providers'], queryFn: getProviders, staleTime: 5 * 60_000 });
  const identities = data?.identities ?? [];
  const hasPassword = data?.hasPassword !== false;
  const { ask, reauthDialog } = useReauthPrompt({ hasPassword, linked: identities.map((i) => i.provider) });
  const [busy, setBusy] = useState(false);
  const discordLinked = identities.some((i) => i.provider === 'discord');
  const sharing = useDiscordSharing(discordLinked);
  const [confirmUnlink, setConfirmUnlink] = useState<ProviderName | null>(null);
  const [showSetPassword, setShowSetPassword] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  if (!data) {
    if (!isError) return null;
    return (
      <Card variant="section" className="space-y-3">
        <h3 className="text-sm font-semibold text-text-secondary flex items-center gap-2">
          <KeyRound className="w-4 h-4" aria-hidden="true" />
          {PROVIDER_COPY.methodsTitle}
        </h3>
        <div className="flex items-center justify-between gap-3">
          <p role="alert" className="text-sm text-text-danger">{ACCOUNT_COPY.identitiesLoadFailed}</p>
          <Button variant="ghost" size="sm" className="min-h-[44px]" onClick={() => void refetch()}>
            {ACCOUNT_COPY.tryAgain}
          </Button>
        </div>
      </Card>
    );
  }

  // A provider the server does not offer stays hidden unless the user already linked it.
  const providers = (['google', 'apple', 'discord'] as const).filter((p) => cfg?.[p] != null || identities.some((i) => i.provider === p));
  const methodCount = (hasPassword ? 1 : 0) + identities.length;
  const allLinked = providers.every((p) => identities.some((i) => i.provider === p));
  const errors = newPassword
    ? validateNewPassword(newPassword, confirmPassword, { username: user?.username, email: user?.email })
    : {};

  const run = async (action: () => Promise<unknown>, success: string) => {
    setBusy(true);
    try {
      const done = await withReauth(action, ask);
      if (done === null) return false;
      toast(success, 'success');
      await refetch();
      return true;
    } catch (err) {
      toast(mapErrorToUserMessage(err, PROVIDER_COPY.actionFailed), 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const link = async (provider: ProviderName, body: ProviderCredentialBody) => {
    await run(() => linkIdentity(provider, body), PROVIDER_COPY.linked(PROVIDER_COPY.providerLabel[provider]));
  };

  // Discord links through a redirect, not an ID token, so there is nothing to await here: the page leaves for Discord.
  const linkDiscord = async () => {
    setBusy(true);
    try {
      await startDiscordLink(ask);
    } finally {
      setBusy(false);
    }
  };

  const toggleSharing = async (next: boolean) => {
    try {
      await sharing.setEnabled(next);
    } catch (err) {
      toast(mapErrorToUserMessage(err, DISCORD_COPY.shareSaveFailed), 'error');
    }
  };

  const unlink = async (provider: ProviderName) => {
    const ok = await run(() => unlinkIdentity(provider), PROVIDER_COPY.unlinked(PROVIDER_COPY.providerLabel[provider]));
    // The server also turns Discord sharing off when Discord is unlinked.
    if (ok && provider === 'discord') void queryClient.invalidateQueries({ queryKey: SHARING_STATUS_KEY });
  };

  const submitPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPassword || errors.password || errors.confirmPassword) return;
    const ok = await run(() => setPassword({ newPassword, confirmPassword }), PROVIDER_COPY.passwordSetDone);
    if (ok) {
      setShowSetPassword(false);
      setNewPassword('');
      setConfirmPassword('');
    }
  };

  return (
    <Card variant="section" className="space-y-3">
      <h3 className="text-sm font-semibold text-text-secondary flex items-center gap-2">
        <KeyRound className="w-4 h-4" aria-hidden="true" />
        {PROVIDER_COPY.methodsTitle}
      </h3>

      <ul className="space-y-2">
        <li className="flex items-center justify-between gap-3 min-h-11">
          <span className="text-sm text-text-primary">{PROVIDER_COPY.password}</span>
          {hasPassword ? (
            <span className="text-sm text-text-muted">{PROVIDER_COPY.passwordIsSet}</span>
          ) : (
            <Button
              variant="secondary"
              size="sm"
              disabled={offlineMode || busy}
              aria-describedby={offlineMode ? ACCOUNT_COPY.offlineNoteId : undefined}
              onClick={() => setShowSetPassword((v) => !v)}
            >
              {PROVIDER_COPY.setPassword}
            </Button>
          )}
        </li>
        {providers.map((provider) => {
          const identity = identities.find((i) => i.provider === provider);
          const label = PROVIDER_COPY.providerLabel[provider];
          return (
            <li key={provider} className="flex items-center justify-between gap-3 min-h-11">
              <span className="min-w-0">
                <span className="block text-sm text-text-primary">{label}</span>
                {identity && (
                  <span className="block truncate text-xs text-text-muted">
                    {identity.isPrivateEmail ? PROVIDER_COPY.privateRelay : identity.email}
                  </span>
                )}
                {identity && methodCount <= 1 && (
                  <span className="block text-xs text-text-muted">{PROVIDER_COPY.lastMethod}</span>
                )}
              </span>
              {identity ? (
                <Button
                  variant="secondary"
                  size="sm"
                  aria-label={`${PROVIDER_COPY.unlink} ${label}`}
                  disabled={offlineMode || busy || methodCount <= 1}
                  aria-describedby={offlineMode ? ACCOUNT_COPY.offlineNoteId : undefined}
                  onClick={() => setConfirmUnlink(provider)}
                >
                  {PROVIDER_COPY.unlink}
                </Button>
              ) : (
                <span className="text-sm text-text-muted">{PROVIDER_COPY.notLinked}</span>
              )}
            </li>
          );
        })}
      </ul>

      {discordLinked && (
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p id="discord-share-label" className="text-sm text-text-primary">{DISCORD_COPY.shareRowLabel}</p>
            <p id="discord-share-help" className="text-xs text-text-muted">{DISCORD_COPY.shareRowHelp}</p>
          </div>
          {sharing.query.isError && sharing.query.data === undefined ? (
            <div className="flex shrink-0 flex-col items-end gap-1">
              <p role="alert" className="text-xs text-text-danger">{SHARING_LOAD_FAILED}</p>
              <Button variant="ghost" size="sm" className="min-h-[44px]" onClick={() => void sharing.query.refetch()}>
                {ACCOUNT_COPY.tryAgain}
              </Button>
            </div>
          ) : (
            <Switch
              checked={sharing.query.data?.enabled === true}
              onChange={(next) => void toggleSharing(next)}
              labelledBy="discord-share-label"
              describedBy="discord-share-help"
              disabled={offlineMode || busy || sharing.saving || sharing.query.data === undefined}
            />
          )}
        </div>
      )}

      {showSetPassword && !hasPassword && (
        <form onSubmit={submitPassword} className="space-y-3">
          <Input
            label={ACCOUNT_COPY.newPasswordLabel}
            type="password"
            isPassword
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            autoComplete="new-password"
            error={errors.password}
          />
          <p className="text-sm text-text-muted">{PASSWORD_RULES}</p>
          <Input
            label={ACCOUNT_COPY.confirmPasswordLabel}
            type="password"
            isPassword
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            autoComplete="new-password"
            error={confirmPassword ? errors.confirmPassword : undefined}
          />
          <Button
            type="submit"
            variant="primary"
            fullWidth
            isLoading={busy}
            disabled={offlineMode || !newPassword || !confirmPassword || Boolean(errors.password || errors.confirmPassword)}
            className="min-h-[44px]"
          >
            {PROVIDER_COPY.setPassword}
          </Button>
        </form>
      )}

      {!discordLinked && providers.includes('discord') && (
        <p id="discord-role-notice" className="text-xs text-text-muted">{DISCORD_COPY.roleNotice}</p>
      )}

      {!allLinked && (
        <ProviderButtons
          mode="link"
          only={providers.filter((p) => !identities.some((i) => i.provider === p))}
          onCredential={link}
          onDiscord={linkDiscord}
        />
      )}
      <ConfirmDialog
        open={confirmUnlink !== null}
        onOpenChange={(o) => !o && setConfirmUnlink(null)}
        title={confirmUnlink ? `${PROVIDER_COPY.unlink} ${PROVIDER_COPY.providerLabel[confirmUnlink]}?` : ''}
        confirmLabel={PROVIDER_COPY.unlink}
        destructive
        onConfirm={() => {
          const provider = confirmUnlink;
          setConfirmUnlink(null);
          if (provider) void unlink(provider);
        }}
      />
      {reauthDialog}
    </Card>
  );
}

import { useState } from 'react';
import { Mail } from 'lucide-react';
import { useAuthStore } from '@festie/shared/stores/authStore';
import { withReauth } from '@festie/shared/services/admin';
import { ACCOUNT_COPY } from '@festie/shared/constants';
import { useResendVerification, useVerificationSent } from '@festie/shared/hooks/useResendVerification';
import { useToast } from '../../lib/toastContext';
import { useIdentities } from '../../hooks/useIdentities';
import { useReauthPrompt } from '../../hooks/useReauthPrompt';
import Button from '../ui/Button';
import { Card } from '../ui/Card';
import { createLazyMount } from '../../lib/lazyMount';
import SectionTitle from './SectionTitle';
import { useOfflineControl } from './useOfflineControl';

const lazyChangeEmail = createLazyMount(() => import('../layout/ChangeEmailModal'));

export default function EmailSection() {
  const { toast } = useToast();
  const user = useAuthStore((s) => s.user);
  const changeEmail = useAuthStore((s) => s.changeEmail);
  const offline = useOfflineControl();
  const { busy: resending, resend } = useResendVerification(
    'Could not resend verification email. Try again.',
    (ok) => ok && toast(ACCOUNT_COPY.verifySent, 'success'),
    (message) => toast(message, 'error'),
  );
  const { cooldown } = useVerificationSent();
  const [showChange, setShowChange] = useState(false);
  const ChangeEmailModal = lazyChangeEmail.useLazyMount(showChange, () => setShowChange(false));
  // A provider-only account has no password; it confirms the change with a recent re-auth instead.
  const { data: identities } = useIdentities();
  const providerOnly = identities?.hasPassword === false;
  const { ask, reauthDialog } = useReauthPrompt({
    hasPassword: !providerOnly,
    linked: identities?.identities.map((i) => i.provider),
  });

  if (!user) return null;

  const handleChange = async (email: string, password?: string) => {
    const message = providerOnly
      ? await withReauth(() => changeEmail(email), ask)
      : await changeEmail(email, password);
    if (message === null) return;
    // Asking for the current address replaces the pending change, so nothing is left to confirm.
    const cancelled = !!user.pendingEmail && email.toLowerCase() === user.email?.toLowerCase();
    toast(cancelled ? ACCOUNT_COPY.emailCancelled : message || 'Check your new address for the verification link.', 'success');
    setShowChange(false);
    await useAuthStore.getState().checkSession();
  };

  return (
    <Card variant="section" className="space-y-3">
      <SectionTitle icon={Mail}>{ACCOUNT_COPY.emailLabel}</SectionTitle>
      {user.email ? (
        <p className="text-sm text-text-primary truncate" title={user.email}>{user.email}</p>
      ) : (
        <p className="text-sm text-text-muted italic">{ACCOUNT_COPY.emailNotSet}</p>
      )}
      {user.pendingEmail ? (
        <div className="text-xs text-text-muted">
          <p>{ACCOUNT_COPY.emailPending(user.pendingEmail)}</p>
          {user.email ? <p>{ACCOUNT_COPY.emailPendingCancel}</p> : null}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {user.email && !user.emailVerified ? (
          <Button variant="secondary" size="sm" isLoading={resending} {...offline(cooldown > 0)} title={cooldown > 0 ? ACCOUNT_COPY.verifyCooldownA11y(cooldown) : undefined} onClick={resend} className="min-h-[44px]" aria-label={ACCOUNT_COPY.verifySendA11y}>
            {ACCOUNT_COPY.verifySendLink}
          </Button>
        ) : null}
        <Button variant="secondary" size="sm" {...offline()} onPointerDown={lazyChangeEmail.prefetch} onFocus={lazyChangeEmail.prefetch} onClick={() => setShowChange(true)} className="min-h-[44px]">
          {user.email ? ACCOUNT_COPY.emailChange : ACCOUNT_COPY.emailAdd}
        </Button>
      </div>
      {showChange && ChangeEmailModal && (
        <ChangeEmailModal
          currentEmail={user.email}
          pendingEmail={user.pendingEmail}
          needsPassword={!providerOnly}
          onClose={() => setShowChange(false)}
          onSubmit={handleChange}
        />
      )}
      {reauthDialog}
    </Card>
  );
}

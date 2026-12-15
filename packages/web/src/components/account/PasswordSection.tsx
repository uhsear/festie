import React, { useState } from 'react';
import { useAuthStore, PASSWORD_CHANGED_MESSAGE } from '@festie/shared/stores/authStore';
import { PASSWORD_RULES, passwordPolicyError } from '@festie/shared/utils';
import { ACCOUNT_COPY } from '@festie/shared/constants';
import { isPasswordIncorrect, mapErrorToUserMessage } from '@festie/shared/services/api';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { useToast } from '../../lib/toastContext';
import { useIdentities } from '../../hooks/useIdentities';
import Button from '../ui/Button';
import Input from '../ui/Input';
import PasswordStrengthMeter from '../auth/PasswordStrengthMeter';
import { Lock } from 'lucide-react';
import { Card } from '../ui/Card';

export default function PasswordSection() {
  const { toast } = useToast();
  const changePassword = useAuthStore((s) => s.changePassword);
  const offlineMode = useUIStore((s) => s.offlineMode);
  const user = useAuthStore((s) => s.user);
  const { data: identities } = useIdentities();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [currentError, setCurrentError] = useState<string | null>(null);
  // The character count stays muted while the user types; it turns to an error once they leave the field short.
  const [newBlurred, setNewBlurred] = useState(false);

  const passwordsMismatch = confirmPassword.length > 0 && newPassword !== confirmPassword;
  const policyError =
    newPassword.length >= 8
      ? passwordPolicyError(newPassword, { username: user?.username, email: user?.email })
      : null;

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword || !newPassword || !confirmPassword) return;
    // The submit button is disabled for short or mismatched passwords, and the fields show those errors inline.
    if (newPassword.length < 8 || newPassword !== confirmPassword) return;

    setSavingPassword(true);
    try {
      await changePassword({ currentPassword, newPassword, confirmPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast(PASSWORD_CHANGED_MESSAGE, 'success');
    } catch (err) {
      if (isPasswordIncorrect(err)) setCurrentError(mapErrorToUserMessage(err, ACCOUNT_COPY.changePasswordFailed));
      else toast(mapErrorToUserMessage(err, ACCOUNT_COPY.changePasswordFailed), 'error');
    } finally {
      setSavingPassword(false);
    }
  };

  // A provider-only account has no password to change; Sign-in methods offers Set a password.
  if (identities?.hasPassword === false) return null;

  return (
    <Card variant="section" className="space-y-3">
      <h3 className="text-sm font-semibold text-text-secondary flex items-center gap-2">
        <Lock className="w-4 h-4" aria-hidden="true" />
        {ACCOUNT_COPY.changePasswordTitle}
      </h3>

      <form onSubmit={handlePasswordChange} className="space-y-3">
        <Input
          label={ACCOUNT_COPY.currentPasswordLabel}
          type="password"
          isPassword
          value={currentPassword}
          onChange={(e) => {
            setCurrentPassword(e.target.value);
            setCurrentError(null);
          }}
          autoComplete="current-password"
          error={currentError ?? undefined}
        />
        <Input
          label={ACCOUNT_COPY.newPasswordLabel}
          type="password"
          isPassword
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          onBlur={() => setNewBlurred(true)}
          autoComplete="new-password"
          error={policyError ?? undefined}
          aria-describedby={newPassword.length > 0 && newPassword.length < 8 ? 'pw-rules pw-hint' : 'pw-rules'}
        />
        <PasswordStrengthMeter password={newPassword} username={user?.username} email={user?.email} />
        {/* Outside the Input so the rule line stays visible while a policy error shows. */}
        <p id="pw-rules" className="text-sm text-text-muted">
          {PASSWORD_RULES}
        </p>
        {newPassword.length > 0 && newPassword.length < 8 && (
          <p id="pw-hint" role={newBlurred ? 'alert' : undefined} className={`text-xs ${newBlurred ? 'text-text-danger' : 'text-text-muted'}`}>
            {ACCOUNT_COPY.passwordMoreChars(8 - newPassword.length)}
          </p>
        )}
        <Input
          label={ACCOUNT_COPY.confirmPasswordLabel}
          type="password"
          isPassword
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          autoComplete="new-password"
          error={passwordsMismatch ? ACCOUNT_COPY.passwordsMismatch : undefined}
        />
        <Button
          type="submit"
          variant="primary"
          fullWidth
          isLoading={savingPassword}
          disabled={
            offlineMode ||
            !currentPassword ||
            !newPassword ||
            !confirmPassword ||
            newPassword.length < 8 ||
            policyError !== null ||
            newPassword !== confirmPassword
          }
          aria-describedby={offlineMode ? ACCOUNT_COPY.offlineNoteId : undefined}
          className="min-h-[44px]"
        >
          {ACCOUNT_COPY.updatePassword}
        </Button>
        {offlineMode && <p className="text-xs text-text-muted">{ACCOUNT_COPY.offlineHint}</p>}
      </form>
    </Card>
  );
}

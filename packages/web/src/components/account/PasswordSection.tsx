import React, { useState } from 'react';
import { useAuthStore, PASSWORD_CHANGED_MESSAGE } from '@festie/shared/stores/authStore';
import { PASSWORD_RULES, passwordPolicyError, validatePasswordChange } from '@festie/shared/utils';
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
import SectionTitle from './SectionTitle';
import { useOfflineControl } from './useOfflineControl';

interface NewPasswordFieldsProps {
  newPassword: string;
  onNewPasswordChange: (value: string) => void;
  confirmPassword: string;
  onConfirmPasswordChange: (value: string) => void;
  /** The form's own error for the new password. It shows once the user leaves the field. */
  newPasswordError?: string;
}

/** New password, strength meter, rules and confirm field, shared by Change password and Set a password. */
export function NewPasswordFields({ newPassword, onNewPasswordChange, confirmPassword, onConfirmPasswordChange, newPasswordError }: NewPasswordFieldsProps) {
  const user = useAuthStore((s) => s.user);
  // An unfinished value is not an error while the user types; it becomes one once they leave the field.
  const [newLeft, setNewLeft] = useState(false);
  const [confirmLeft, setConfirmLeft] = useState(false);

  const tooShort = newPassword.length > 0 && newPassword.length < 8;
  const policyError =
    newPassword.length >= 8
      ? passwordPolicyError(newPassword, { username: user?.username, email: user?.email })
      : null;
  const showMismatch =
    confirmPassword.length > 0 &&
    newPassword !== confirmPassword &&
    (confirmLeft || confirmPassword.length >= newPassword.length);

  return (
    <>
      <Input
        label={ACCOUNT_COPY.newPasswordLabel}
        type="password"
        isPassword
        value={newPassword}
        onChange={(e) => onNewPasswordChange(e.target.value)}
        onFocus={() => setNewLeft(false)}
        onBlur={() => setNewLeft(true)}
        autoComplete="new-password"
        error={policyError ?? (newLeft && newPassword.length >= 8 ? newPasswordError : undefined)}
        aria-describedby={tooShort ? 'pw-rules pw-hint' : 'pw-rules'}
      />
      <PasswordStrengthMeter password={newPassword} username={user?.username} email={user?.email} />
      {/* Outside the Input so the rule line stays visible while a policy error shows. */}
      <p id="pw-rules" className="text-sm text-text-muted">
        {PASSWORD_RULES}
      </p>
      {tooShort && (
        <p id="pw-hint" role={newLeft ? 'alert' : undefined} className={`text-xs ${newLeft ? 'text-text-danger' : 'text-text-muted'}`}>
          {ACCOUNT_COPY.passwordMoreChars(8 - newPassword.length)}
        </p>
      )}
      <Input
        label={ACCOUNT_COPY.confirmPasswordLabel}
        type="password"
        isPassword
        value={confirmPassword}
        onChange={(e) => onConfirmPasswordChange(e.target.value)}
        onFocus={() => setConfirmLeft(false)}
        onBlur={() => setConfirmLeft(true)}
        autoComplete="new-password"
        error={showMismatch ? ACCOUNT_COPY.passwordsMismatch : undefined}
      />
    </>
  );
}

export default function PasswordSection() {
  const { toast } = useToast();
  const changePassword = useAuthStore((s) => s.changePassword);
  const offlineMode = useUIStore((s) => s.offlineMode);
  const offline = useOfflineControl();
  const user = useAuthStore((s) => s.user);
  const { data: identities } = useIdentities();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [currentError, setCurrentError] = useState<string | null>(null);

  const errors = validatePasswordChange(currentPassword, newPassword, confirmPassword, { username: user?.username, email: user?.email });
  const hasErrors = Object.keys(errors).length > 0;

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    // The submit button is disabled while there are errors, and the fields show them inline.
    if (hasErrors) return;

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
      <SectionTitle icon={Lock}>{ACCOUNT_COPY.changePasswordTitle}</SectionTitle>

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
        <NewPasswordFields
          newPassword={newPassword}
          onNewPasswordChange={setNewPassword}
          confirmPassword={confirmPassword}
          onConfirmPasswordChange={setConfirmPassword}
          newPasswordError={errors.password}
        />
        <Button
          type="submit"
          variant="primary"
          fullWidth
          isLoading={savingPassword}
          {...offline(hasErrors)}
          className="min-h-[44px]"
        >
          {ACCOUNT_COPY.updatePassword}
        </Button>
        {offlineMode && <p className="text-xs text-text-muted">{ACCOUNT_COPY.offlineHint}</p>}
      </form>
    </Card>
  );
}

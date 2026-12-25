import { View } from 'react-native';
import { passwordStrength } from '@festie/shared/utils';
import Meter from './Meter';

interface PasswordStrengthMeterProps {
  password: string;
  username?: string | null;
  email?: string | null;
}

/** Strength bar under a new-password field. UX guidance only: the shared password policy is authoritative. */
export default function PasswordStrengthMeter({ password, username, email }: PasswordStrengthMeterProps) {
  if (password.length === 0) return null;
  const strength = passwordStrength(password, { username, email });
  return (
    <View accessible accessibilityRole="text" accessibilityLabel={`Password strength: ${strength.label}`}>
      <Meter value={strength.score * 25} label={`Password: ${strength.label.toLowerCase()}`} />
    </View>
  );
}

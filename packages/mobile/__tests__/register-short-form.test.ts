import { describe, expect, it } from 'vitest';
import { read } from './read-source';

describe('sign-up has no confirm-password field', () => {
  const src = read('app/(auth)/register.tsx');

  it('drops the confirm field and its ref', () => {
    expect(src).not.toContain('confirmRef');
    expect(src).not.toContain('Confirm password');
  });

  it('the password Next key opens the date-of-birth picker', () => {
    expect(src).toContain('onSubmitEditing={() => dobTermsRef.current?.openDobPicker()}');
    expect(read('components/DobTermsFields.tsx')).toContain('onPress={openDobPicker}');
  });

  it('still sends confirmPassword so a server rollback keeps sign-up working', () => {
    expect(src).toContain('confirmPassword: password,');
  });

  it('shows the shared DOB hint as visible text', () => {
    expect(read('components/DobTermsFields.tsx')).toContain('<Text style={styles.hint}>{AUTH_COPY.dobHint}</Text>');
  });
});

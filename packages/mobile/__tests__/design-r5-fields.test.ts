// Design sweep r5, mobile field primitives: Android ripple via AppPressable, readable error text.
import { describe, it, expect } from 'vitest';
import { read } from './read-source';

const norm = (p: string) => read(p).replace(/\r\n/g, '\n');

describe.each(['components/AuthField.tsx', 'components/ProviderButtons.tsx', 'components/admin/AdminFields.tsx'])('%s', (name) => {
  it('uses AppPressable, not TouchableOpacity', () => {
    const src = norm(name);
    expect(src).not.toContain('TouchableOpacity');
    expect(src).toContain('AppPressable');
  });
});

describe('AuthField error line', () => {
  it('is 14px label type with a positive top margin', () => {
    const src = norm('components/AuthField.tsx');
    expect(src).toMatch(/error: \{ \.\.\.typeStyle\('label'\)/);
    expect(src).not.toMatch(/marginTop: -t\.spacing/);
  });
});

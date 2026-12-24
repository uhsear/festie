import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const files = [
  'app/(tabs)/account.tsx',
  'components/AccountPaymentHandlesSection.tsx',
  'components/AccountDataSection.tsx',
  'components/AccountDisplayNameSection.tsx',
  'components/AccountEmailVerifySection.tsx',
  'app/settings/[section].tsx',
  'components/settings/LinkRow.tsx',
];

describe('T10 account rows at large text', () => {
  it.each(files)('%s does not clamp rowHint to one line', (f) => {
    expect(read(f)).not.toContain('rowHint} numberOfLines={1}');
  });
  it.each([files[0]!, files[4]!, files[5]!, files[6]!])('%s does not middle-ellipsize', (f) => {
    expect(read(f)).not.toContain('ellipsizeMode="middle"');
  });
  it('puts the send link button below the address, so the address keeps the width of the card', () => {
    const card = read(files[4]!);
    expect(card).toContain('style={[styles.row, largeText && styles.rowWrap]}');
    expect(card).toContain('style={[styles.resend, largeText && styles.resendBelow]}');
    expect(card).toMatch(/resendBelow: \{\s*flexBasis: '100%',/);
  });
});

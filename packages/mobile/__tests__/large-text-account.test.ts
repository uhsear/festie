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
  it.each([
    ['components/LowPowerControls.tsx', 2],
    ['components/CrewLiveLocation.tsx', 3],
    ['components/AccountPublicScheduleSection.tsx', 1],
    ['app/settings/[section].tsx', 1],
  ])('%s stacks each switch under full-width words, and drops the icon', (f, switches) => {
    const src = read(f);
    expect(src.match(/<AppSwitch\b/g)).toHaveLength(switches);
    expect(src.match(/large && styles\.rowStacked/g)).toHaveLength(switches);
    expect(src.match(/large && styles\.rowBodyStacked/g)).toHaveLength(switches);
    expect(src.match(/<AppSwitch\s+style=\{large && styles\.switchStacked\}/g)).toHaveLength(switches);
    // RowIcon hides itself at large text. The live-location row has its own wider icon column, so it hides that.
    if (f === 'components/CrewLiveLocation.tsx') expect(src).toMatch(/\{large \? null : \(\s*<View style=\{styles\.rowIcon\}/);
    else expect(src).toContain('<RowIcon');
  });
  it('a stacked switch sets its own side: React Native pins an iOS switch to the start of the row', () => {
    expect(read('components/account/styles.ts')).toMatch(/switchStacked: \{ alignSelf: 'flex-end' \}/);
    expect(read('components/ToggleRow.tsx')).toMatch(/<AppSwitch\s+style=\{large && styles\.switchStacked\}/);
    expect(read('components/AccountNotificationsSection.tsx')).toMatch(/<AppSwitch\s+style=\{large && styles\.switchStacked\}/);
  });
  it.each([
    ['components/DiscordSharingRow.tsx', 1],
    ['app/wrap.tsx', 1],
    ['components/CrewPolls.tsx', 1],
    ['app/admin/lineup-import.tsx', 4],
    ['components/admin/SetTimeAlertsPanel.tsx', 1],
  ])('%s centres the switch of a row with no hint on its label', (f, switches) => {
    expect(read(f).match(/<AppSwitch\s+style=\{\{ alignSelf: 'center' \}\}/g)).toHaveLength(switches);
  });
});

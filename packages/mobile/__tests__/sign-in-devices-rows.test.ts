// Source-level guards for the sign-in methods and signed-in devices cards (mobile tests run without an RN renderer).
import { describe, expect, it } from 'vitest';
import { DISCORD_COPY } from '@festie/shared/constants/discordCopy';
import { DISCORD_MOBILE_COPY } from '@festie/shared/constants/discordMobileCopy';
import { read } from './read-source';

const count = (src: string, text: string) => src.split(text).length - 1;

describe('sign-in method rows', () => {
  const buttons = read('components/ProviderButtons.tsx');
  const section = read('components/AccountSignInMethodsSection.tsx');

  it('draws the "or" on the sign-in screens only', () => {
    expect(count(buttons, 'PROVIDER_COPY.divider')).toBe(1);
    expect(buttons).toMatch(/\{mode === 'signin' \? <Text style=\{styles\.divider\}>\{PROVIDER_COPY\.divider\}<\/Text> : null\}/);
  });

  it('has no Password row, and still counts the password as a method', () => {
    expect(section).not.toMatch(/PROVIDER_COPY\.password\w*/);
    expect(section).toContain('const methodCount = (state.hasPassword ? 1 : 0) + state.identities.length;');
    expect(section).toContain('const onlyMethod = methodCount <= 1;');
    expect(section).toContain('const unlinkBlocked = onlyMethod || offlineMode;');
  });

  it('draws nothing when the card would hold only its title, but keeps both load errors and their retry', () => {
    const empty = section.indexOf('if (rows.length === 0 && !message && !error && !cfgFailed) return null;');
    expect(empty).toBeGreaterThan(section.indexOf('ACCOUNT_COPY.identitiesLoadFailed'));
    expect(section).toMatch(/\{cfgFailed \? \([^]*PROVIDER_COPY\.loadFailed[^]*onPress=\{loadProviders\}/);
    expect(section).toContain('if (cfgFailed) loadProviders();');
  });
});

describe('sign-in rows line up with the other settings rows', () => {
  it('each provider has its logo in the icon column, in both files that draw the rows', () => {
    const section = read('components/AccountSignInMethodsSection.tsx');
    expect(section.match(/<ProviderIcon provider=\{p\} \/>/g)).toHaveLength(2);
    const buttons = read('components/ProviderButtons.tsx');
    expect(buttons).toContain('name={`logo-${provider}`}');
    expect(buttons).toMatch(/const nameText = \(\s*<>\s*\{only\?\.\[0\] \? <ProviderIcon provider=\{only\[0\]\} \/> : null\}/);
    // Icon column plus its gap: the sharing row starts where the provider names start.
    expect(read('components/DiscordSharingRow.tsx')).toContain('paddingLeft: t.spacing[4] + 24 + t.spacing[3]');
  });

  it('large text drops the logo, and the sharing row moves back to the names', () => {
    expect(read('components/ProviderButtons.tsx')).toMatch(
      /export function ProviderIcon\([^]*?const large = useLargeText\(\);\s*if \(large\) return null;\s*return \(\s*<View style=\{styles\.linkIcon\}/,
    );
    const row = read('components/DiscordSharingRow.tsx');
    expect(row).toContain('<View style={[styles.block, large && styles.blockLarge]}>');
    expect(row).toContain('blockLarge: { paddingLeft: t.spacing[4] }');
  });
});

describe('Discord sharing row', () => {
  const row = read('components/DiscordSharingRow.tsx');

  it('replaces the full consent text with the short line only while sharing is on', () => {
    // Turning the switch on records consent to the full text, so that text must be on screen until then.
    expect(row).toContain('const sharingOn = enabled === true && !loadFailed;');
    expect(row).toMatch(/\{sharingOn \? \([^]*DISCORD_MOBILE_COPY\.sharingShort[^]*\) : null\}/);
    expect(row).toMatch(/\{!sharingOn \|\| detailsOpen \? <Text style=\{styles\.help\}>\{DISCORD_MOBILE_COPY\.sharingHelp\}<\/Text> : null\}/);
    expect(count(row, 'DISCORD_MOBILE_COPY.sharingShort')).toBe(1);
    expect(count(row, 'DISCORD_MOBILE_COPY.sharingHelp')).toBe(1);
  });

  it('the short line still says that the whole server can see a comparison', () => {
    expect(DISCORD_COPY.shareRowShort).toBe('People in the party favors Discord server can post and see a comparison of your picks.');
    expect(DISCORD_MOBILE_COPY.sharingShort).toBe(DISCORD_COPY.shareRowShort);
  });

  it('Details is a 44pt button that says whether it is open', () => {
    expect(row).toContain('accessibilityState={{ expanded: detailsOpen }}');
    expect(row).toMatch(/textButton: \{ minHeight: 44/);
  });
});

describe('signed-in devices', () => {
  const src = read('components/AccountDevicesSection.tsx');
  const confirm = src.slice(src.indexOf('const confirmSignOut ='), src.indexOf('const confirmSignOutOthers ='));
  const renderRow = src.slice(src.indexOf('const renderRow ='), src.indexOf('<View style={styles.card}>'));

  it('the row button asks first and never signs the device out itself', () => {
    expect(renderRow).toContain('onPress={() => confirmSignOut(d)}');
    expect(renderRow).not.toMatch(/\bsignOut\(/);
    expect(count(src, 'signOut(d.id)')).toBe(1);
    expect(confirm).toMatch(/Alert\.alert\([^]*deviceSubtitle\(d\)[^]*style: 'cancel'[^]*style: 'destructive', onPress: \(\) => void run\(\(\) => signOut\(d\.id\)/);
  });

  it('the spoken name carries the device line, so equal devices differ', () => {
    expect(renderRow).toContain('accessibilityLabel={`${ACCOUNT_COPY.signOutDevice} ${deviceTitle(d)}, ${deviceSubtitle(d)}`}');
  });

  it('lists this device, then three others, then Show all, then the others button', () => {
    const marks = [
      '{devices.filter((d) => d.current).map(renderRow)}',
      '{(showAll ? others : others.slice(0, OTHER_ROWS)).map(renderRow)}',
      '{others.length > OTHER_ROWS ? (',
      '`Show all (${others.length})`',
      'onPress={confirmSignOutOthers}',
    ].map((m) => src.indexOf(m));
    expect(marks).not.toContain(-1);
    expect(marks).toEqual([...marks].sort((a, b) => a - b));
    expect(src).toContain('const OTHER_ROWS = 3;');
  });
});

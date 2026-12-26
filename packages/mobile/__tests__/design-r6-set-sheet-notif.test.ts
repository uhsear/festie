import { describe, it, expect } from 'vitest';
import { read } from './read-source';

describe('design sweep r6: set sheet (mobile)', () => {
  const sheet = read('app/set/[setId].tsx');
  const styles = read('components/set-detail/styles.ts');

  it('a read-only note input wears the disabled token pair, not an opacity', () => {
    expect(sheet).not.toContain('opacity: 0.6');
    expect(sheet.match(/readOnly && styles\.noteInputLocked/g)).toHaveLength(1);
    expect(styles).toMatch(/noteInputLocked:\s*\{[^}]*bg\.disabled[^}]*text\.disabled/s);
  });

  it('sheet, clash and also-plays targets use the 48dp Android floor', () => {
    expect(read('hooks/useTokens.ts')).toContain("Platform.OS === 'android' ? 48 : 44");
    expect(styles).toContain('t.minTarget');
    expect(styles).not.toMatch(/(minHeight|minWidth|width|height): 44/);
    for (const f of ['components/ClashPrompt.tsx', 'components/AlsoPlaysSection.tsx']) {
      const src = read(f);
      expect(src).toContain('t.minTarget');
      expect(src).not.toContain('minHeight: 44');
    }
  });

  it('also-plays chip is disabled with tokens, not opacity', () => {
    const src = read('components/AlsoPlaysSection.tsx');
    expect(src).not.toContain('opacity: 0.5');
    expect(src).toContain('chipDisabled: { backgroundColor: t.colors.bg.disabled }');
    expect(src).toContain('chipTextDisabled');
  });

  it('keeps dismissed clash pairs across sheet reopenings', () => {
    const src = read('components/ClashPrompt.tsx');
    expect(src).toContain('const dismissedPairs = new Set<string>()');
    expect(src).toContain('dismissedPairs.add(key)');
    expect(src).toContain('new Set(dismissedPairs)');
  });

  it('set-to-set rows swap the open sheet instead of stacking', () => {
    for (const f of ['components/SetContextSection.tsx', 'components/AlsoPickedSection.tsx', 'components/AlsoPlaysSection.tsx']) {
      expect(read(f)).toContain('router.replace(`/set/');
      expect(read(f)).not.toContain('router.push(`/set/');
    }
  });

  it('not-found and load-error states lead back to the schedule', () => {
    expect(sheet).toContain("router.replace('/(tabs)')");
    expect(sheet).toContain('action={{ label: SET_SHEET_COPY.setLink.back, onPress: backToSchedule }}');
    expect(sheet).toContain('secondaryAction={{ label: SET_SHEET_COPY.setLink.back, onPress: backToSchedule }}');
  });

  it('announces reminder warnings on iOS only, and the note input is named like its heading', () => {
    expect(sheet).not.toMatch(/useAnnounce\(/);
    expect(sheet).toContain('accessibilityLabel="Your note"');
    expect(sheet).not.toContain('Personal note');
  });

  it('reminder summary wraps and who-going rows show an avatar', () => {
    expect(sheet).not.toMatch(/numberOfLines=\{largeText \? undefined : 1\}>\s*\{reminderSummary\}/);
    expect(sheet).toContain('<Avatar name={o.name} image={o.avatarUrl}');
  });

  it('links to the notifications section of More from every reminder warning', () => {
    expect(sheet).not.toContain("router.push('/(tabs)/account')");
    expect(sheet.match(/params: \{ section: 'notifications' \}/g)).toHaveLength(2);
    const account = read('app/(tabs)/account.tsx');
    expect(account).toContain('useLocalSearchParams');
    expect(account).toContain('pendingSection');
    expect(read('app/inbox.tsx')).toContain("params: { section: 'notifications' }");
  });

  it('uses the shared Spotify link copy', () => {
    expect(sheet).toContain('SPOTIFY_LINK_COPY.open');
    expect(sheet).toContain('SPOTIFY_LINK_COPY.a11y(');
  });

  it('unselected reminder chips use the input border token', () => {
    expect(styles).toMatch(/reminderChip:\s*\{[^}]*border\.input/s);
    expect(read('components/AccountNotificationPrefsSection.tsx')).toMatch(/chip:\s*\{[^}]*border\.input/s);
  });
});

describe('design sweep r6: inbox and notification settings (mobile)', () => {
  const inbox = read('app/inbox.tsx');

  it('inbox announces on iOS only while a live region carries the header error', () => {
    expect(inbox).toContain('useAnnounceIos(error && items.length > 0');
    expect(inbox).toContain('useAnnounce(error && items.length === 0');
  });

  it('inbox spinner follows the pull gesture, not every focus load', () => {
    expect(inbox).toContain('refreshing={pulling}');
    expect(inbox).not.toContain('refreshing={loading}');
  });

  it('inbox row body uses the 14px role', () => {
    expect(inbox).toMatch(/rowBody: \{ \.\.\.typeStyle\('label', 400, \{ brandFace: true \}\)/);
  });

  it('status card row is a ToggleRow shared with the prefs rows', () => {
    const section = read('components/AccountNotificationPrefsSection.tsx');
    expect(section).toContain('<ToggleRow');
    expect(section).toContain('hint={STATUS_CARD.hint}');
    expect(section).toContain("import ToggleRow from './ToggleRow'");
  });

  it('prefs skeletons are labelled progress bars', () => {
    const prefs = read('components/AccountNotificationPrefsSection.tsx');
    expect(prefs).toContain('accessibilityLabel="Loading notification settings"');
    expect(prefs).toContain('accessibilityLabel="Loading festival settings"');
  });
});

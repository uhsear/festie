import { describe, it, expect } from 'vitest';
import { read } from './read-source';

describe('design sweep r5: notification preferences (mobile)', () => {
  const prefs = read('components/AccountNotificationPrefsSection.tsx');
  const push = read('components/AccountNotificationsSection.tsx');

  it('disables every preference control while offline and says why once', () => {
    expect(prefs).toContain('useUIStore((s) => s.offlineMode)');
    expect(prefs).toContain('disabled={offlineMode}');
    expect(prefs).toContain('disabled={globalOff || offlineMode}');
    expect(prefs.match(/editable=\{!offlineMode\}/g)).toHaveLength(2);
    // Set reminders is the master switch for Must See reminders too.
    expect(prefs).toContain('editable={!offlineMode && prefs.setReminders}');
    expect(prefs.match(/NOTIFICATION_TOPIC_COPY\.updateFailedOffline\}<\/Text>/g)).toHaveLength(1);
  });

  it('greys what push delivers while push is off, says why, and locks nothing', () => {
    expect(read('app/settings/[section].tsx')).toContain('<AccountNotificationPrefsSection pushOn={push.registered} />');
    // On-device reminders do not need push, so they keep their colour.
    expect(prefs).toContain('color={value && (r.onDevice || pushOn) ? t.colors.accent.aqua : t.colors.text.secondary}');
    expect(prefs).toContain('color={quietOn && pushOn ? t.colors.accent.aqua : t.colors.text.secondary}');
    // The rows for one festival follow the same rule as the main list.
    expect(prefs).toContain('<FestivalTopicsRows key={topicsAttempt} pushOn={pushOn} ');
    expect(prefs).toContain('color={!globalOff && subs[r.key] && pushOn ? t.colors.accent.aqua : t.colors.text.secondary}');
    expect(prefs).toMatch(
      /\{pushOn \? null : <Text[^>]*>Push is off on this phone\. These still show in your inbox\.<\/Text>\}/,
    );
    const locks = prefs.match(/\b(?:disabled|editable)=\{[^}]*\}/g) ?? [];
    expect(locks.length).toBeGreaterThan(0);
    expect(locks.filter((lock) => lock.includes('pushOn'))).toEqual([]);
  });

  it('draws only the Must See select as a row and keeps the form field as the default', () => {
    expect(prefs.match(/variant="row"/g)).toHaveLength(1);
    expect(prefs).toMatch(/<ModalSelect\s+variant="row"\s+label=\{NOTIFICATION_TOPIC_COPY\.mustSeeTitle\}/);
    const fields = read('components/admin/AdminFields.tsx');
    expect(fields).toContain("variant = 'field',");
    expect(fields).toContain("const isRow = variant === 'row';");
    expect(fields).toContain('isRow ? styles.settingsRow : [styles.input, styles.selectRow]');
    expect(fields).toContain('{isRow ? null : <Text style={styles.label}>{label}</Text>}');
  });

  it('never double-announces a message that has a live region', () => {
    for (const src of [prefs, push]) {
      expect(src).toContain('useAnnounceIos(');
      expect(src).not.toMatch(/useAnnounce\(/);
    }
  });

  it('ties each hint to its switch and lets the whole row toggle it', () => {
    const row = read('components/ToggleRow.tsx');
    expect(prefs).toContain('<ToggleRow');
    expect(row).toContain('accessibilityRole="switch"');
    expect(row).toContain('accessibilityHint={hint}');
    expect(row).toContain('onPress={() => onValueChange(!value)}');
    expect(push).toContain('accessibilityRole="switch"');
    expect(push).toContain('accessibilityHint={hint}');
  });
});

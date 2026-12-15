import { describe, it, expect } from 'vitest';
import { read } from './read-source';

// Source-level guards (mobile tests run without an RN renderer).
describe('design r5 account cluster', () => {
  it('delete waits for the crew list (R5-182, R5-183) and offers Cancel (R5-184)', () => {
    const src = read('components/AccountDangerSection.tsx');
    expect(src).toContain('const crewsBlocked = crewsFailed || crewsLoading;');
    expect(src).toMatch(/const confirmDelete = \(\) => \{\s+if \(crewsBlocked\) return;/);
    expect(src).toMatch(/const handleDelete = async \(\) => \{\s+if \(crewsBlocked\) return;/);
    expect(src).toContain('.finally(() => setCrewsLoading(false))');
    expect(src).toContain('ACCOUNT_COPY.deleteCancel');
    expect(src).toContain('onOpened?.()');
    expect(src).toContain('setAccessibilityFocus');
  });

  it('delete password field name equals its visible label (R5-185)', () => {
    const src = read('components/AccountDangerSection.tsx');
    expect(src).toContain('accessibilityLabel={ACCOUNT_COPY.deletePasswordLabel}');
    expect(src).not.toContain('Account password to confirm deletion');
  });

  it('account screen has a jump row, scrolls the danger form into view and catches openURL (R5-186, R5-277)', () => {
    const src = read('app/(tabs)/account.tsx');
    expect(src).toContain('testID={`account-jump-${s.id}`}');
    expect(src).toContain('scrollRef.current?.scrollTo({ y: sectionTops.current[id] ?? 0 })');
    expect(src).toContain('scrollToEnd');
    expect(src).toContain('Linking.openURL(WEB_MANAGE_URL).catch(');
    expect(src).not.toMatch(/void Linking\.openURL\(WEB_MANAGE_URL\)/);
  });

  it('account forms show a visible label above every field (R5-190)', () => {
    expect(read('components/AccountPasswordSection.tsx').match(/styles\.inputLabel\}>/g)).toHaveLength(5);
    expect(read('components/AccountEmailSection.tsx').match(/styles\.inputLabel\}>/g)).toHaveLength(2);
    expect(read('components/AccountDisplayNameSection.tsx')).toContain('styles.inputLabel');
  });

  it('privacy contents rows name the visible text and each section links back (R5-191)', () => {
    const src = read('app/privacy.tsx');
    expect(src).toContain('accessibilityLabel={`${index + 1}. ${section.title}`}');
    expect(src).toContain('accessibilityHint="Jumps to this section"');
    expect(src).toContain('Back to contents');
  });

  it('payment clear control is an AppPressable (R5-195)', () => {
    const src = read('components/AccountPaymentHandlesSection.tsx');
    expect(src).not.toContain('TouchableOpacity');
    expect(src).toContain('minWidth: 44');
  });

  it('display name stays open after save (R5-198)', () => {
    const src = read('components/AccountDisplayNameSection.tsx');
    expect(src).not.toContain('setTimeout');
    expect(src).not.toContain('setOpen(false);\n      }, 1800)');
  });
});

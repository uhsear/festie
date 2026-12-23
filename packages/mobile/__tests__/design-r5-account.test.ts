import { describe, it, expect } from 'vitest';
import { read } from './read-source';

// Source-level guards (mobile tests run without an RN renderer).
describe('design r5 account cluster', () => {
  it('delete waits for the crew list (R5-182, R5-183) and offers Cancel (R5-184)', () => {
    const src = read('components/AccountDangerSection.tsx');
    // The crew load and blocking rules live in the shared hook; useAccountDeletion.test.ts runs them.
    const hook = read('../shared/src/hooks/useAccountDeletion.ts');
    expect(hook).toContain('const crewsBlocked = crewsFailed || crewsLoading;');
    expect(hook).toContain('.finally(() => setCrewsLoading(false))');
    expect(src).toMatch(/crewsBlocked,[^;]*\} =\s+useAccountDeletion\(open\);/);
    expect(src).toMatch(/const confirmDelete = \(\) => \{\s+if \(crewsBlocked\) return;/);
    expect(src).toMatch(/const handleDelete = async \(\) => \{\s+if \(crewsBlocked\) return;/);
    expect(src).toContain('ACCOUNT_COPY.deleteCancel');
    expect(src).toContain('onOpened?.()');
    expect(src).toContain('setAccessibilityFocus');
  });

  it('delete password field name equals its visible label (R5-185)', () => {
    const src = read('components/AccountDangerSection.tsx');
    expect(src).toMatch(/\slabel=\{ACCOUNT_COPY\.deletePasswordLabel\}/);
    expect(src).not.toContain('Account password to confirm deletion');
  });

  it('More has a row per page, scrolls the danger form into view and catches openURL (R5-186, R5-277; the manage link is in-app since R4-291)', () => {
    const src = read('app/(tabs)/account.tsx');
    expect(src).toContain('testID={`account-row-${s.id}`}');
    expect(src).toContain('scrollToEnd');
    expect(read('app/settings/[section].tsx')).toContain('Linking.openURL(url).catch(');
  });

  it('an opened account form scrolls its row to the top of the page', () => {
    const page = read('app/settings/[section].tsx');
    expect(page).toContain('scrollTo(cardTop.current + (rowTop.current[row] ?? 0) - t.spacing[2])');
    expect(page.match(/onFormShown=\{\(\) => showRow\('\w+'\)\}/g)).toHaveLength(4);
    for (const [name, forms] of [['DisplayName', 1], ['Email', 1], ['Password', 2], ['PaymentHandles', 1]] as const) {
      const src = read(`components/Account${name}Section.tsx`);
      expect(src.match(/useFormShown\(open, onFormShown\)/g), name).toHaveLength(forms);
      expect(src.match(/<View style=\{styles\.form\} onLayout=\{onFormLayout\}>/g), name).toHaveLength(forms);
    }
  });

  it('the account rows share one card, so each draws a hairline and not a card of its own', () => {
    for (const name of ['DisplayName', 'Email', 'Password', 'PaymentHandles']) {
      const src = read(`components/Account${name}Section.tsx`);
      expect(src, name).toContain('<View style={divider && styles.divider}>');
      expect(src, name).not.toContain('styles.card');
    }
  });

  it('Save display name is off, from the button and the keyboard, while there is nothing to save', () => {
    const src = read('components/AccountDisplayNameSection.tsx');
    expect(src).toContain('const saveDisabled = offlineMode || !trimmed || trimmed === currentName;');
    expect(src).toContain('onSubmitEditing={() => !saveDisabled && void submit()}');
    expect(src).toContain('disabled={saveDisabled}');
  });

  it('account forms show a visible label above every field (R5-190) and do not repeat it as the placeholder', () => {
    expect(read('components/AccountPasswordSection.tsx')).not.toMatch(/\splaceholder=/);
    expect(read('components/AccountEmailSection.tsx')).not.toMatch(/\splaceholder=/);
    expect(read('components/AccountPasswordSection.tsx').match(/\slabel=\{ACCOUNT_COPY\.\w+PasswordLabel\}/g)).toHaveLength(5);
    expect(read('components/AccountEmailSection.tsx').match(/\slabel=\{ACCOUNT_COPY\.email\w+Label\}/g)).toHaveLength(2);
    expect(read('components/AccountDisplayNameSection.tsx')).toMatch(/\slabel=\{DISPLAY_NAME_LABEL\}/);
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

  it('display name, password and payment forms stay open after save (R5-198)', () => {
    const src = read('components/AccountDisplayNameSection.tsx');
    expect(src).not.toContain('setTimeout');
    expect(src).not.toContain('setOpen(false);\n      }, 1800)');
    expect(read('components/AccountPasswordSection.tsx')).not.toContain('setTimeout');
    expect(read('components/AccountPaymentHandlesSection.tsx')).not.toContain('setTimeout');
  });
});

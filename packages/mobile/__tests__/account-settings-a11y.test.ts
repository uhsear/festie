import { describe, it, expect } from 'vitest';
import { read } from './read-source';

// Source-level guards: mobile tests run in plain node with no RN render harness.
describe('account settings a11y and offline states', () => {
  it('disables delete-account submit offline', () => {
    const src = read('components/AccountDangerSection.tsx');
    expect(src).toContain("const submitBlocked = submitting || offlineMode || identitiesStatus === 'loading' || crewsBlocked;");
    expect(src).toContain('disabled={submitBlocked}');
    expect(src).toMatch(/variant="danger"\s+icon="trash"\s+loading=\{submitting\}/);
  });

  it('shows disabled state and labels loading on the devices section', () => {
    const src = read('components/AccountDevicesSection.tsx');
    expect(src).toMatch(/onPress=\{confirmSignOutOthers\}\s+disabled=\{offlineMode \|\| signingOutId !== null\}/);
    expect(src).toContain('accessibilityLabel="Loading devices"');
  });

  it('exposes privacy sub-headings as headers and caps width', () => {
    const src = read('app/privacy.tsx');
    expect(src).toContain('<Text style={styles.subHeading} accessibilityRole="header">');
    expect(src).toContain('maxWidth: 600');
  });

  it('privacy links fail soft, keep label-in-name and use 44pt rows', () => {
    const src = read('app/privacy.tsx');
    expect(src).toContain('ACCOUNT_COPY.contactSupportNoMail(address)');
    expect(src).not.toMatch(/void Linking\.openURL/);
    expect(src).toContain('accessibilityLabel="Delete your account"');
    expect(src).toContain('openPage(DELETE_ACCOUNT_PATH)');
    expect(src).toContain('accessibilityLabel="Read the previous policy"');
    expect(src).not.toContain('Open the account deletion page');
  });

  it('reads each history stat tile as one label and value', () => {
    const src = read('components/AccountHistorySection.tsx');
    expect(src).toContain("const spoken = value === '—' ? 'not rated yet' : value;");
    expect(src).toContain('<View style={styles.stat} accessible accessibilityLabel={`${label}: ${spoken}`}>');
  });

  it('marks the history card titles as headers', () => {
    const src = read('components/AccountHistorySection.tsx');
    expect(src).toContain('<SectionLabel>Your festival timeline</SectionLabel>');
    expect(src).toContain('<SectionLabel>Your all-time top artists</SectionLabel>');
    expect(read('components/SectionLabel.tsx')).toContain('<Text accessibilityRole="header"');
  });
});

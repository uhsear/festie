// Source-level guards for the account, wrap, inbox and rate accessibility fixes.
import { read } from './read-source';

describe('design sweep: account, wrap, inbox, rate', () => {
  it('memory actions meet the 44pt target', () => {
    const src = read('components/RatingButtons.tsx');
    expect(src).toMatch(/memoryAction: \{\s*minHeight: 44/);
    expect(src.match(/style=\{styles\.memoryAction\}/g)).toHaveLength(3);
  });

  it('wrap pages are accessible and dots name their card', () => {
    const src = read('app/wrap.tsx');
    expect(src).toMatch(/accessible\s+accessibilityLabel=\{`Card \$\{index \+ 1\} of/);
    expect(src).toContain('card ${i + 1} of ${cards.length}');
    expect(src.match(/Couldn't share/g)).toHaveLength(2);
  });

  it('account link rows keep their visible title and hint in the name', () => {
    const src = read('app/(tabs)/account.tsx');
    expect(src).not.toMatch(/<LinkRow[^>]*accessibilityLabel/);
    expect(read('app/settings/[section].tsx')).not.toMatch(/<LinkRow[^>]*accessibilityLabel/);
    expect(read('components/settings/LinkRow.tsx')).not.toContain('accessibilityLabel');
    expect(src).toContain('busy: loggingOut');
  });

  it('push row uses sentence case, a toast, and an offline hint', () => {
    const src = read('components/AccountNotificationsSection.tsx');
    expect(src).not.toContain('Alert.alert');
    expect(src).toContain('Connect to change this.');
    expect(src).toContain('>Push notifications<');
  });

  it('app/inbox.tsx skeleton rows sit in a named progressbar', () => {
    expect(read('app/inbox.tsx')).toMatch(/accessible accessibilityRole="progressbar" accessibilityState=\{\{ busy: true \}\} accessibilityLabel="Loading notifications"/);
  });

  it('app/rate.tsx loading skeleton is named', () => {
    expect(read('app/rate.tsx')).toMatch(/accessibilityRole="progressbar"\s+accessibilityLabel="Loading your sets"/);
  });
});

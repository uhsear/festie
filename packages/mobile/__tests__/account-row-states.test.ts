// Source-level guards: mobile tests run without an RN renderer.
import { describe, expect, it } from 'vitest';
import { read } from './read-source';

describe('account rows show their real state', () => {
  it('the display name form holds only a draft, and drops it after a save and on close', () => {
    const src = read('components/AccountDisplayNameSection.tsx');
    expect(src).not.toContain('useState(currentName)');
    // `??`, not `||`: the empty text from the Clear button is an edit.
    expect(src).toContain('const value = draft ?? currentName;');
    expect(src).toMatch(/const reset = \(\) => \{\s+setDraft\(null\);/);
    expect(src).toMatch(/await updateDisplayName\(trimmed\);\s+setDraft\(null\);/);
  });

  it('Unlink shows progress on its own row and blocks every other Unlink and Link Discord until it ends', () => {
    const src = read('components/AccountSignInMethodsSection.tsx');
    const unlink = src.slice(src.indexOf('const unlink ='), src.indexOf('const confirmUnlink ='));
    expect(unlink).toContain('setBusyProvider(provider);');
    expect(unlink).toMatch(/finally \{\s+setBusyProvider\(null\);/);
    expect(src).toContain('loading={busyProvider === p}');
    expect(src).toContain('disabled={unlinkBlocked || busyProvider !== null}');
    expect(src).toContain("loading={busyProvider === 'discord'}");
    expect(src).toContain('disabled={busyProvider !== null}');
  });

  it('Download my data says why it is off when offline, and a running download keeps its own text', () => {
    const src = read('components/AccountDataSection.tsx');
    expect(src).toContain('{busy ? DATA_COPY.busy : offlineMode ? ACCOUNT_COPY.offlineHint : DATA_COPY.hint}');
    // The row is read from its text, so a hint with the same words would be spoken twice.
    expect(src).not.toContain('accessibilityHint');
  });

  it('Download my data has one icon, level with its title like Save battery, and a spinner only while it runs', () => {
    const src = read('components/AccountDataSection.tsx');
    expect(src).not.toContain('share-outline');
    expect(src.match(/<RowIcon\b/g)).toHaveLength(2);
    expect(src).toMatch(/\{busy \? <ActivityIndicator [^>]*\/> : null\}/);
  });
});

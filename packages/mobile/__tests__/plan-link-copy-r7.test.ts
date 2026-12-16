import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');

describe('r7: plan link Copy link', () => {
  const src = read('components/PlanLinkPanel.tsx');

  it('copies the link with expo-clipboard beside Share link', () => {
    expect(src).toContain("import * as Clipboard from 'expo-clipboard'");
    expect(src).toContain('Clipboard.setStringAsync(view.url)');
    expect(src).toContain('label="Copy link"');
    expect(src.indexOf('label="Share link"')).toBeLessThan(src.indexOf('label="Copy link"'));
  });

  it('confirms with Copied, announced to screen readers', () => {
    expect(src).toContain('Copied');
    expect(src).toContain('accessibilityLiveRegion="polite"');
    expect(src).toContain("useAnnounceIos(copied ? 'Copied' : null)");
  });

  it('declares expo-clipboard and bumps the app version for the native build', () => {
    expect(JSON.parse(read('package.json')).dependencies['expo-clipboard']).toBeTruthy();
    expect(JSON.parse(read('app.json')).expo.version).toBe('1.7.0');
  });
});

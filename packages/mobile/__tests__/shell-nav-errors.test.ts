// Design sweep R2 shell cluster: sheet safe area and a11y, boundary roles and copy, boot overlay name, Sync now.
import { describe, it, expect } from 'vitest';
import { read } from './read-source';

describe('meeting-point-new sheet', () => {
  const src = read('app/meeting-point-new.tsx');
  it('pads the form above the home indicator and marks every state modal', () => {
    expect(src).toContain('paddingBottom: insets.bottom + t.spacing[4]');
    expect(src).toContain('accessibilityViewIsModal');
    expect(src).toMatch(/return gate\(\s*<KeyboardAvoidingView[^>]*>\s*<ScrollView/);
  });
  it('hides the tabs from TalkBack for both form sheets', () => {
    const tabs = read('app/(tabs)/_layout.tsx');
    expect(tabs).toContain("FORM_SHEET_ROUTES = ['set', 'meeting-point-new']");
    expect(tabs).toContain('FORM_SHEET_ROUTES as readonly string[]');
  });
});

describe('empty and error states', () => {
  it('gives titles a header role and scrolls EmptyState at large text', () => {
    const empty = read('components/EmptyState.tsx');
    expect(empty).toContain('accessibilityRole="header"');
    expect(empty).toContain('largeText ? ScrollView : View');
    expect(read('components/ErrorBoundary.tsx')).toContain('accessibilityRole="header"');
  });
  it('names the not-found screen', () => {
    expect(read('app/+not-found.tsx')).toContain("title: 'Page not found'");
  });
  it('uses the web generic-error heading and reassures', () => {
    const src = read('components/ErrorBoundary.tsx');
    expect(src).toContain('Something broke');
    expect(src).not.toContain('unexpected error occurred');
    expect(src).toContain('Your picks are saved on this device.');
  });
});

describe('offline bars and boot overlay', () => {
  const bar = read('components/OfflineBanner.tsx');
  it('offers Sync now on the Syncing bar through the shared drain', () => {
    expect(bar).toContain('offlineQueue.drainQueue()');
    expect(bar).toContain('accessibilityLabel="Sync now"');
  });
  it('lets the bars wrap instead of truncating at large text', () => {
    expect(bar.match(/numberOfLines=\{BAR_LINES\}/g)).toHaveLength(3);
    expect(bar).toContain('BAR_LINES = 2');
  });
  it('names the boot overlay for screen readers from the first frame', () => {
    const boot = read('components/BootOverlay.tsx');
    expect(boot).toContain('accessibilityLabel="Festie, loading"');
    expect(boot).toContain('accessibilityRole="progressbar"');
  });
});

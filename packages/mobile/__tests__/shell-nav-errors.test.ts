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
    expect(read('app/+not-found.tsx')).toContain("title: COPY.notFound.title");
  });
  it('uses the web generic-error heading and reassures', () => {
    const src = read('components/ErrorBoundary.tsx');
    expect(src).toContain('describeError(error, { offline })');
    expect(src).not.toContain('unexpected error occurred');
    expect(src).not.toContain('Your picks are saved on this device.');
  });
});

describe('offline bars and boot overlay', () => {
  const bar = read('components/OfflineBanner.tsx');
  it('offers Sync now on the Syncing bar through the shared drain', () => {
    expect(bar).toContain('offlineQueue.drainQueue()');
    expect(bar).toContain("accessibilityLabel={flushing ? 'Syncing' : 'Sync now'}");
  });
  it('lets the bars wrap fully instead of truncating at large text', () => {
    expect(bar).not.toContain('BAR_LINES');
  });
  it('names the boot overlay for screen readers from the first frame', () => {
    const boot = read('components/BootOverlay.tsx');
    expect(boot).toContain("'Festie, loading'");
    expect(boot).toContain('accessibilityRole="progressbar"');
  });
});

describe('design sweep R4 shell errors and overlays', () => {
  it('classifies boundary errors through the shared describeError, offline-aware', () => {
    const src = read('components/ErrorBoundary.tsx');
    expect(src).toContain("from '@festie/shared/utils'");
    expect(src).toContain('s.offlineMode');
  });
  it('builds the failed-sync sheet on SheetShell with one Close', () => {
    const bar = read('components/OfflineBanner.tsx');
    expect(bar).toContain('<SheetShell');
    expect(bar).not.toContain('<Modal');
    expect(bar).not.toContain('ModalToastHost');
    expect(bar.match(/accessibilityLabel="Close"/g)).toBeNull();
    expect(bar.match(/backdropLabel="Close"/g)).toHaveLength(1);
  });
  it('keeps the Review cue out of the truncated failed-bar text', () => {
    expect(read('components/OfflineBanner.tsx')).toContain('<Text style={styles.reviewCue}>Review</Text>');
  });
  it('caps toast width and drops the tab-bar clearance off the tabs', () => {
    const src = read('components/Toaster.tsx');
    expect(src).toContain('maxWidth: TOAST_MAX_WIDTH');
    expect(src).toContain("useSegments()[0] === '(tabs)'");
  });
});

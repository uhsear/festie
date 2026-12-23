// Source-level guards for design-sweep r3 shell fixes (mobile vitest runs in plain node, no RN renderer).
import { read } from './read-source';

describe('top banner stack', () => {
  const layout = read('app/_layout.tsx');
  it('sits in flow above the navigator and hands it a zero top inset while a bar shows', () => {
    expect(layout).toContain('style={styles.topBanners}');
    expect(layout.indexOf('style={styles.topBanners}')).toBeLessThan(layout.indexOf('<SafeAreaInsetsContext.Provider value={navigatorInsets}>'));
    expect(layout).toContain('topBannerHeight > 0 ? { ...insets, top: 0 } : insets');
    expect(layout).not.toContain('nativeHeaderOffset');
    expect(layout).not.toContain('topOverlay');
  });
  it('caps the overlay and shows one non-urgent bar at a time', () => {
    expect(layout).toContain("maxHeight: '40%'");
    expect(layout).toContain('flexGrow: 0');
    expect(layout).toContain('{!announcementActive && !sosActive && (');
  });
  it('scales banner text no further than MAX_FONT_SCALE', () => {
    expect(read('components/AnnouncementBanner.tsx')).toContain('maxFontSizeMultiplier={MAX_FONT_SCALE}');
    expect(read('components/VerifyEmailBanner.tsx')).toContain('maxFontSizeMultiplier={MAX_FONT_SCALE}');
  });
});

describe('failed-sync bar', () => {
  const bar = read('components/OfflineBanner.tsx');
  it('is announced and at least 44pt tall', () => {
    const failed = bar.slice(bar.indexOf('if (showFailed) {'), bar.indexOf('if (showOffline) {'));
    expect(failed).toContain('accessibilityLiveRegion="polite"');
    expect(failed).toContain('minHeight: insets.top + 44');
    expect(failed).not.toContain('headerPadsBelow');
    expect(bar).toContain('AccessibilityInfo.announceForAccessibility');
    expect(bar).toContain('<Text style={styles.sheetTitle} accessibilityRole="header">');
  });
});

describe('boot overlay and error boundary', () => {
  it('folds the status line into the overlay label and announces it', () => {
    const boot = read('components/BootOverlay.tsx');
    expect(boot).toContain('`Festie, loading. ${statusLine}`');
    expect(boot).toContain('AccessibilityInfo.announceForAccessibility(statusLine)');
  });
  it('scrolls the fallback and names the escape action honestly', () => {
    const src = read('components/ErrorBoundary.tsx');
    expect(src).toContain('<ScrollView');
    expect(src).toContain('flexGrow: 1');
    expect(src).toContain("onEscape ? 'Back to the schedule' : RETRY_LABEL");
    expect(src).toContain('announceForAccessibility(`${heading}. ${action}`)');
    expect(src).toContain('accessibilityViewIsModal');
  });
});

describe('verify banner error state and toast role', () => {
  it('marks a failed send as danger and offers Try again', () => {
    const src = read('components/VerifyEmailBanner.tsx');
    expect(src).toContain('t.colors.text.danger');
    expect(src).toContain('error ? ACCOUNT_COPY.tryAgain');
  });
  it('shows the short title while idle and still speaks the full sentence', () => {
    const src = read('components/VerifyEmailBanner.tsx');
    expect(src).toContain('const idle = !error && !sent;');
    expect(src).toContain('accessibilityLabel={idle ? ACCOUNT_COPY.verifyBannerBody(user.email) : undefined}');
    expect(src).toMatch(/idle\s+\? ACCOUNT_COPY\.verifyBannerTitle/);
    expect(src).toMatch(/ {2}messageIdle: \{ flexBasis: 0, minWidth: 0 \}/);
    // label sets no fontFamily, so it cannot sit on top of body: the two never merge.
    expect(src).toContain('idle ? s.textIdle : s.text,');
  });
  it('gives the toast message a button role', () => {
    const toast = read('components/Toaster.tsx');
    expect(toast).toContain('accessibilityLabel={`${toast.message}. Dismiss`}');
    expect(toast.slice(toast.indexOf('style={styles.messageHit}'))).toContain('accessibilityRole="button"');
  });
});

describe('privacy screen', () => {
  const src = read('app/privacy.tsx');
  it('has a contents list that scrolls to each section', () => {
    expect(src).toContain('On this page');
    expect(src).toContain('scrollRef.current?.scrollTo');
  });
  it('catches link failures and keeps the previous-policy link a 44pt row', () => {
    expect(src).not.toContain('void Linking.openURL');
    expect(src).toContain('.catch(');
    expect(src).toContain('Read the previous policy');
  });
  it('renders ScreenHeader with a back button instead of the native header', () => {
    expect(src).toContain('<ScreenHeader');
    expect(src).toContain('title={ACCOUNT_COPY.privacyTitle}');
    expect(src).toContain('onBack=');
    expect(src).not.toContain('Stack.Screen');
    expect(read('components/ScreenHeader.tsx')).toContain('accessibilityLabel="Back"');
    expect(read('app/_layout.tsx')).toMatch(/name="privacy"\s+options=\{\{ presentation: 'card', headerShown: false \}\}/);
  });
  it('tells the user when a link fails to open', () => {
    expect(src).toMatch(/Linking\.openURL\(SERVICE_URL\)\.catch[\s\S]*alertLinkFailed\(SERVICE_URL\)/);
    expect(read('components/GuestLegalFooter.tsx')).toMatch(/browser fallback failed[\s\S]*alertLinkFailed\(url\)/);
  });
  it('moves screen-reader focus to the heading after a jump', () => {
    expect(src).toContain('AccessibilityInfo.setAccessibilityFocus(handle)');
    expect(src).toContain('onPress={() => jumpTo(index)}');
  });
  it('emphasises "Label:" lead-ins and links the account page', () => {
    expect(src).toContain('styles.bulletLead');
    expect(src).toContain('openPage(ACCOUNT_PATH)');
    expect(src.match(/accessibilityLabel="Read the Terms of Service"\s+accessibilityHint="Opens in a browser sheet"/)).not.toBeNull();
  });
});

describe('connection banners (design sweep r4)', () => {
  const bar = read('components/OfflineBanner.tsx');
  it('shows the shared socket-down cue as a neutral status row', () => {
    expect(bar).toContain("from '@festie/shared/hooks/useSocketDownCue'");
    expect(bar).toContain('const showSocketDown = socketDown && !showFailed && !showOffline && !showSyncing');
    expect(bar).toContain('SOCKET_DOWN_COPY');
  });
  it('lets the bar text wrap fully, since the overlay height is measured', () => {
    expect(bar).not.toContain('numberOfLines={BAR_LINES}');
    expect(bar).not.toContain('BAR_LINES');
  });
  it('marks Sync now busy and tells the user when nothing synced', () => {
    expect(bar).toContain('accessibilityState={{ disabled: flushing, busy: flushing }}');
    expect(bar).toContain('offlineQueue.syncNowCopy(result)');
  });
  it('uses AppPressable for every bar and sheet control, and tracks retrying rows by id', () => {
    expect(bar).not.toContain('TouchableOpacity');
    expect(bar).toContain('retryingIds.has(item.clientId)');
    expect(bar).toContain('SYNC_RECOVERED_COPY');
  });
  it('leaves the scrim to SheetShell, which hides it from the screen-reader order, so only one control is named Close', () => {
    expect(bar).toContain('<SheetShell');
    expect(bar).not.toContain('modalDismissArea');
    expect(bar).not.toContain('accessibilityLabel="Close"');
    expect(read('components/SheetShell.tsx')).toMatch(/onPress=\{onClose\} accessible=\{false\}/);
  });
});

describe('round 5 shell fixes', () => {
  it('picks the error boundary action from the error kind (R5-281)', () => {
    const src = read('components/ErrorBoundary.tsx');
    expect(src).toContain("kind === 'update' ? 'Reload'");
    expect(src).toContain("retryable ? 'Try again'");
    expect(src).toContain('Updates.reloadAsync()');
  });
  it('labels only the rows in flight as Retrying (R5-286)', () => {
    const src = read('components/OfflineBanner.tsx');
    expect(src).toContain("retryingIds.has(item.clientId) ? 'Retrying…' : RETRY_LABEL");
  });
  it('disables only the tapped festival card and keeps the past row under skeletons (R5-291, R5-293)', () => {
    const src = read('components/FestivalList.tsx');
    expect(src).toContain('isSelecting={selectingId === item.festival.id}');
    expect(src).toContain("alignSelf: 'stretch'");
  });
});

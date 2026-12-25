import { describe, expect, it } from 'vitest';
import { read } from './read-source';

const sheet = read('app/set/[setId].tsx');

describe('set sheet design sweep round 4', () => {
  it('disables the clash Keep buttons and the note input when the festival is archived', () => {
    expect(read('components/ClashPrompt.tsx')).toContain('disabled={readOnly}');
    expect(sheet).toContain('readOnly={readOnly}');
    expect(sheet.match(/editable=\{!readOnly\}/g)).toHaveLength(1);
    expect(sheet).toContain('SET_SHEET_COPY.readOnlyNote');
    expect(sheet).toContain('onRetry={readOnly ? undefined');
  });

  it('disables Also plays "Pick this one too" when archived', () => {
    expect(read('components/AlsoPlaysSection.tsx')).toContain('useFestivalReadOnly()');
  });

  it('gives the header name and the section labels a header role', () => {
    expect(sheet).toMatch(/testID="set-sheet-artist"\s*accessibilityRole="header"/);
    expect(read('components/AlsoPlaysSection.tsx')).toContain('style={styles.sectionLabel} accessibilityRole="header"');
    expect(read('components/SetContextSection.tsx').match(/accessibilityRole="header"/g)).toHaveLength(2);
  });

  it('uses the 12px caption role for the stage pill and the 14px label role for the live badge, not the 10px micro role', () => {
    expect(read('components/set-detail/styles.ts')).toMatch(/stageText: \{\s*\.\.\.typeStyle\('caption', 600\)/);
    expect(read('components/LiveBadge.tsx')).toContain('<StatusWord ');
    expect(read('components/StatusWord.tsx')).toContain("typeStyle('label', 600, ");
    expect(sheet).not.toMatch(/styles\.stageText[^>]*numberOfLines/);
  });

  it('uses AppPressable, never TouchableOpacity, on the sheet controls', () => {
    for (const rel of ['app/set/[setId].tsx', 'components/set-detail/CloseButton.tsx', 'components/set-detail/NoteStatus.tsx', 'components/AlsoPickedSection.tsx']) {
      expect(read(rel)).not.toContain('TouchableOpacity');
    }
    expect(sheet).toContain('<PickPressable');
  });

  // A form sheet starts below the status bar; a cold link opens the same route as a full-screen card.
  it('adds the status-bar inset only when the route opened as a card, on both platforms', () => {
    expect(sheet).toContain('const canGoBack = useCanGoBack();');
    expect(sheet).toContain('const [openedAsCard] = useState(!canGoBack);');
    expect(sheet).toContain('const topInset = openedAsCard ? Math.max(t.spacing[3], insets.top) : t.spacing[3];');
  });

  it('offers no failed-pick Retry when the festival is archived', () => {
    expect(sheet).toContain("{!readOnly && (pickSync?.state === 'failed' || retryingPick) ? (");
  });

  // The set sheet already shows the photo, genres and links, so a second artist sheet would only repeat them.
  it('draws the title and the B2B link labels as plain text that opens nothing', () => {
    expect(sheet).toContain('<DisplayWords text={artistName} fontSize={styles.artist.fontSize} />');
    expect(sheet).not.toMatch(/ArtistName(Runs|Button|Inline)|artistOpenActions|useArtistSheetStore|chevron-forward/);
  });

  it('announces reminder warnings for VoiceOver', () => {
    expect(sheet).toContain('useAnnounceIos(deliveryMessage)');
    expect(sheet).toContain('useAnnounceIos(reminderFailed ? SET_SHEET_COPY.status.reminderNotSaved : null)');
  });

  // The crew scoping itself is tested in shared useSetCrew.test.ts.
  it('reads who is going from the shared hook, and clashes from the picks a guest has too', () => {
    expect(sheet).toContain('useSetCrew(set ?? null)');
    expect(sheet).toContain('clashingSets(sets, myPicks, set.id)');
    expect(sheet).toContain('useFestivalDataStore(selectMyPicks)');
  });

  it('leads with the time and shows a check on the active reminder chip', () => {
    const time = sheet.indexOf('<Animated.Text style={[styles.time, dateLineStyle]}');
    expect(time).toBeGreaterThan(-1);
    expect(time).toBeLessThan(sheet.indexOf('Priority picker'));
    expect(sheet).toContain('name="checkmark"');
  });

  it('renders inbox rows with no target without a press handler', () => {
    const inbox = read('app/inbox.tsx');
    expect(inbox).toContain('hasNotificationTarget(data)');
    expect(inbox).toContain('<Skeleton');
  });
});

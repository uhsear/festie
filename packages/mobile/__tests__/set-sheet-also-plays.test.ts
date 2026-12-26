// Source-level guards for the T55 mobile set sheet. Mobile vitest runs in plain
// node with no RN renderer, so these read the files directly.
import { read } from './read-source';

const sheet = read('app/set/[setId].tsx');
const also = read('components/AlsoPlaysSection.tsx');
const clash = read('components/ClashCards.tsx');

describe('set sheet (source-level guards)', () => {
  it('renders Also plays, member colour and the View as button', () => {
    expect(sheet).toContain('<AlsoPlaysSection');
    expect(sheet).toContain('<SetContextSection');
    expect(sheet).toContain('viewAsButtonLabel');
    expect(sheet).toContain('<Avatar name={o.name}');
    expect(sheet).toContain('canView(');
  });

  it('labels artist links and groups them per artist for B2B sets', () => {
    expect(sheet).toContain('artistLinkEntries(entry.links)');
    expect(sheet).toContain('label={link.label}');
    expect(sheet).not.toContain('{key}</Text>');
    expect(sheet).not.toContain('label={link.key}');
    expect(sheet).toContain('isB2B ?');
  });

  // A long name was repeated in the button, and the row broke it letter by letter.
  it('leaves the row to the name: a short button text, and a name that wraps as a whole', () => {
    expect(sheet).toMatch(/style=\{styles\.viewAsText\}[^>]*>\s*\{VIEW_AS_LABEL\}/);
    expect(sheet).toContain('accessibilityLabel={viewAsButtonLabel(o.name)}');
    expect(read('components/set-detail/styles.ts')).not.toMatch(/ {2}crewName: \{[^}]*flex: 1,/);
  });

  it('gives the name the whole line at large text, and caps the priority beside it', () => {
    expect(read('components/set-detail/styles.ts')).toMatch(/ {2}crewInfoLarge: \{\s*flexBasis: '100%',/);
    expect(sheet).toMatch(/styles\.crewPriority[^>]*maxFontSizeMultiplier=\{MAX_FONT_SCALE\}/);
    expect(sheet).toContain('<Text style={styles.crewName}>{o.name}</Text>');
  });

  it('cuts a name of one word with "…" instead of breaking inside the word', () => {
    expect(sheet).toMatch(/<Text style=\{styles\.crewNameLine\} numberOfLines=\{\/\\s\/\.test\(o\.name\) \? undefined : 1\}>\s*<Text style=\{styles\.crewName\}>/);
    expect(read('components/set-detail/styles.ts')).toMatch(/ {2}crewNameLine: \{[^}]*flexGrow: 1,\s*flexShrink: 1,/);
  });

  it('offers no clash to settle on an archived festival', () => {
    expect(sheet).toContain('set && !readOnly ? clashingSets(');
  });

  it('offers no clash to settle on a set that has ended', () => {
    expect(sheet).toMatch(/\{conflicts\.length > 0 && status\?\.status !== 'past' \? \(\s*<ClashPrompt/);
  });

  it('keeps the View as button outside the accessible info group', () => {
    const start = sheet.indexOf('style={[styles.crewInfo, largeText && styles.crewInfoLarge]}');
    expect(start).toBeGreaterThan(-1);
    const end = sheet.indexOf('</View>', sheet.indexOf('meta.label}</Text>', start));
    const info = sheet.slice(start, end);
    expect(info).toContain('accessible');
    expect(info).not.toContain('AppPressable');
    expect(sheet.indexOf('styles.viewAsButton')).toBeGreaterThan(end);
  });
});

describe('AlsoPlaysSection (source-level guards)', () => {
  // The arrows must line up: "In your picks" sat after the arrow and pushed it out of its column.
  it('keeps the arrow last in the row link and says in words that a time is picked', () => {
    const picked = also.indexOf('{COPY.alsoPlays.picked}\n');
    expect(picked).toBeGreaterThan(0);
    expect(also.indexOf('name="chevron-forward"')).toBeGreaterThan(picked);
    expect(also).toContain("${slotPicked ? `, ${COPY.alsoPlays.picked}` : ''}. Open this set.");
  });

  it('uses the shared hook, copy and typeStyle without one-line clipping', () => {
    expect(also).toContain('useAlsoPlays(');
    expect(also).toContain('COPY.alsoPlays');
    expect(also).toContain('typeStyle(');
    expect(also).not.toContain('numberOfLines={1}');
    expect(also).not.toContain('socket.io-client');
  });
});

describe('ClashCards catch instead (source-level guards)', () => {
  it('offers the catch button', () => {
    expect(clash).toContain('catchOption');
    expect(clash).toContain('COPY.alsoPlays.catchInstead');
  });
});

describe('set sheet order and same-time cap (DP-36)', () => {
  it('puts the pick control before map actions and context', () => {
    const pick = sheet.indexOf('PRIORITY_BUTTONS.map');
    expect(pick).toBeGreaterThan(sheet.indexOf('accessibilityRole="header"'));
    for (const later of ['styles.stageActions', '<AlsoPlaysSection', '<SetContextSection']) {
      expect(sheet.indexOf(later)).toBeGreaterThan(pick);
    }
  });

  it('orders the sheet: listen, who is going, note, other sets, links, report', () => {
    const marks = [
      'styles.stageActions',
      'styles.spotifySection',
      '{whoTitle}',
      'styles.panelButton',
      '<AlsoPlaysSection',
      '<SetContextSection',
      '<AlsoPickedSection',
      'styles.chipRow',
      'styles.linkRow',
      'MODERATION_COPY.reportSetAction',
    ];
    const at = marks.map((mark) => sheet.indexOf(mark));
    expect(at).not.toContain(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it('opens the set from the whole row, with no name press inside it', () => {
    for (const rel of ['components/SetContextSection.tsx', 'components/AlsoPickedSection.tsx']) {
      const src = read(rel);
      expect(src).not.toContain('<ArtistName');
      expect(src).toContain('artistDisplayName(');
      expect(src).toContain('{...artistOpenActions(');
      expect(src).toContain('name="chevron-forward"');
    }
    expect(also).toContain('name="chevron-forward"');
  });

  it('says Before and After to a screen reader too', () => {
    expect(read('components/SetContextSection.tsx')).toContain('openA11y(artist, stage, spokenSetTimeRange(e.set), lead)');
  });

  it('offers no dead pick or compass control on a read-only festival', () => {
    expect(sheet).toContain('canPick && (!readOnly || myPick)');
    expect(sheet).toContain('myPick && !readOnly ?');
    expect(sheet).toContain('{readOnly ? null : <GuideToSet set={set} />}');
  });

  it('caps the same-time list at three rows with a See all row', () => {
    const ctx = read('components/SetContextSection.tsx');
    expect(ctx).toContain('OVERLAP_PREVIEW_LIMIT = 3');
    expect(ctx).toContain('overlaps.slice(0, OVERLAP_PREVIEW_LIMIT)');
    expect(ctx).toContain('COPY.setContext.overlapSeeAll(');
    // "See all" never stands in for a single hidden row.
    expect(ctx).toContain('overlaps.length <= OVERLAP_PREVIEW_LIMIT + 1');
  });
});

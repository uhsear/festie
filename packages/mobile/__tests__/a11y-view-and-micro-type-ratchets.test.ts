// Source-scan ratchets (no ESLint, so the mobile lint config stays untouched):
//  1. A <View> with an accessibilityLabel, or role text/image, needs accessible={true}. Without it
//     iOS ignores the label and VoiceOver never reads it.
//  2. 10pt micro text carries meaning and actions for too many users; its use may not grow.
// Today's offenders are counted below. Fix one and lower its number; never raise one.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) return sourceFiles(rel);
    return /\.tsx$/.test(e.name) ? [rel] : [];
  });
}

/** Opening tags `<View ...>` of a source text. Tracks braces and quotes so `=>` inside a prop does not end the tag. */
export function viewTags(src: string): string[] {
  const tags: string[] = [];
  const start = /<View(?=[\s>/])/g;
  let m: RegExpExecArray | null;
  while ((m = start.exec(src))) {
    let depth = 0;
    let quote = '';
    let i = m.index;
    for (; i < src.length; i++) {
      const c = src[i]!;
      if (quote) {
        if (c === quote && src[i - 1] !== '\\') quote = '';
      } else if (depth === 0 && (c === '"' || c === "'")) quote = c;
      else if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === '>' && depth === 0 && src[i - 1] !== '=') break;
    }
    tags.push(src.slice(m.index, i + 1));
  }
  return tags;
}

export const isUnreachableLabel = (tag: string) =>
  (/\baccessibilityLabel=/.test(tag) || /accessibilityRole="(text|image)"/.test(tag)) && !/\baccessible\b/.test(tag);

const scanned = [...sourceFiles('app'), ...sourceFiles('components')].map((rel) => ({
  rel,
  src: readFileSync(join(root, rel), 'utf8'),
}));

const UNREACHABLE_VIEW_ALLOWLIST: Record<string, number> = {
  'app/(tabs)/account.tsx': 1,
  'app/admin/analytics.tsx': 8,
  'app/admin/audit.tsx': 1,
  'app/admin/festival-links.tsx': 1,
  'app/admin/index.tsx': 5,
  'app/admin/organization-detail.tsx': 1,
  'app/admin/organizations.tsx': 1,
  'app/crew-compare.tsx': 2,
  'app/picks-image.tsx': 3,
  'components/admin/AdminFields.tsx': 1,
  'components/admin/ArtistMergePanel.tsx': 3,
  'components/admin/SelectionBar.tsx': 1,
  'components/BeaconModal.tsx': 1,
  'components/ClashChip.tsx': 1,
  'components/CrewMeetingPoints.tsx': 2,
  'components/CrewSuggestionStrip.tsx': 1,
  'components/OfflineBanner.tsx': 1,
  'components/PhaseHomeActions.tsx': 1,
  'components/picks/PicksBulkPanel.tsx': 1,
  'components/picks/PicksControlsRow.tsx': 1,
  'components/picks/PicksOrderRow.tsx': 1,
  'components/RatingButtons.tsx': 1,
  'components/schedule/ScheduleControls.tsx': 1,
  'components/SegmentedControl.tsx': 1,
  'components/TimelineView.tsx': 1,
};

const MICRO_BASELINE = 27;
const microCount = (src: string) => (src.match(/typeStyle\('micro'|fontSize:\s*10\b/g) ?? []).length;

describe('a11y view ratchet', () => {
  it('flags a labelled or role=text View without accessible', () => {
    expect(isUnreachableLabel('<View accessibilityLabel="x" style={s}>')).toBe(true);
    expect(isUnreachableLabel('<View accessibilityRole="text" onLayout={() => go()}>')).toBe(true);
    expect(isUnreachableLabel('<View accessible accessibilityLabel="x">')).toBe(false);
    expect(isUnreachableLabel('<View style={s}>')).toBe(false);
    expect(viewTags('<View onLayout={(e) => a(e)} accessibilityLabel="x"><Text/></View>')[0]).toContain('accessibilityLabel');
  });

  it('adds no View with an unreachable label', () => {
    const found: Record<string, number> = {};
    for (const { rel, src } of scanned) {
      const n = viewTags(src).filter(isUnreachableLabel).length;
      if (n > 0) found[rel] = n;
    }
    for (const [rel, n] of Object.entries(found)) {
      expect(n, `${rel}: a labelled or role=text/image View needs accessible`).toBeLessThanOrEqual(UNREACHABLE_VIEW_ALLOWLIST[rel] ?? 0);
    }
  });
});

describe('micro type ratchet', () => {
  it('does not grow', () => {
    const total = scanned.reduce((sum, f) => sum + microCount(f.src), 0);
    expect(total).toBeLessThanOrEqual(MICRO_BASELINE);
  });
});

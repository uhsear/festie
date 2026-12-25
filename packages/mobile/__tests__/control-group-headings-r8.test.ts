// Owner decision 2026-12-15: a control group whose only name was a hidden accessibilityLabel on a
// non-accessible View gets a small visible heading (caption 600, text.secondary, role header).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8');

const GROUPS: [string, string][] = [
  ['components/picks/PicksControlsRow.tsx', 'Group picks by'],
  ['components/picks/PicksOrderRow.tsx', 'Order sets'],
  ['components/schedule/ScheduleControls.tsx', 'DISCOVER_COPY.genres.groupA11y'],
  ['components/SegmentedControl.tsx', '{accessibilityLabel}'],
  ['components/RatingButtons.tsx', '{groupLabel}'],
];

describe('control group headings', () => {
  it.each(GROUPS)('%s prints a visible header-role heading', (rel, text) => {
    const src = read(rel);
    expect(src).toContain(text);
    expect(src).toMatch(/accessibilityRole="header"/);
    expect(src).toMatch(/typeStyle\('caption', 600\)/);
    expect(src).toMatch(/text\.secondary/);
  });

  it('the theme options print a visible header-role heading, drawn by SectionLabel like every settings group', () => {
    expect(read('app/settings/[section].tsx')).toMatch(
      /<SectionLabel>\{ACCOUNT_COPY\.themeTitle\}<\/SectionLabel>\s*<View style=\{styles\.card\} accessibilityRole="radiogroup">/,
    );
    const label = read('components/SectionLabel.tsx');
    expect(label).toMatch(/accessibilityRole="header"/);
    expect(label).toMatch(/typeStyle\('label', 600/);
    expect(label).toMatch(/text\.secondary/);
  });

  it('SegmentedControl and RatingButtons take showHeading, default true', () => {
    expect(read('components/SegmentedControl.tsx')).toMatch(/showHeading = true/);
    expect(read('components/RatingButtons.tsx')).toMatch(/showHeading = true/);
  });

  it('callers that already print the group name turn the heading off', () => {
    expect(read('app/picks-image.tsx').match(/showHeading=\{false\}/g)).toHaveLength(3);
    expect(read('components/CrewMyDays.tsx')).toContain('showHeading={false}');
    expect(read('app/caught.tsx')).toContain('showHeading={false}');
    expect(read('app/set/[setId].tsx')).toContain('showHeading={false}');
  });

  it('the Lineup view switch has no heading, because Cards, Timeline and Grid name it', () => {
    expect(read('components/schedule/ScheduleViewSwitcher.tsx')).toMatch(/<SegmentedControl[^>]*>[^>]*showHeading=\{false\}/);
  });

  it('the Timeline stage dots have no heading, because the stage name beside them is one', () => {
    const src = read('components/TimelineView.tsx');
    expect(src).not.toContain('COPY.grid.stagesLabel');
    expect(src).toMatch(/style=\{\[styles\.stageHeaderText, [^>]*accessibilityRole="header"/);
  });

  it('the Lineup Group by chips print their visible header-role heading', () => {
    const controls = read('components/schedule/ScheduleControls.tsx');
    expect(controls).toMatch(
      /<Text\s+style=\{styles\.groupByLabel\}\s+accessibilityRole="header"\s+accessibilityLabel=\{COPY\.schedule\.groupBySets\}[^>]*>\s*\{COPY\.schedule\.groupBy\}\s*<\/Text>\s*<View style=\{styles\.groupByChips\} accessibilityRole="toolbar">/,
    );
    expect(read('components/schedule/styles.ts')).toMatch(
      /groupByLabel: \{\s*\.\.\.typeStyle\('caption', 600\),\s*color: t\.colors\.text\.secondary,/,
    );
  });

  it('picks-image retry uses the shared label', () => {
    const src = read('app/picks-image.tsx');
    expect(src).toContain('linkButton(RETRY_LABEL, crew.retry)');
    expect(src).not.toContain("linkButton('Retry'");
  });
});

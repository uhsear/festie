import { describe, expect, it } from 'vitest';
import { read } from './read-source';

// Mobile vitest has no RN renderer, so these read the sources.
const screen = read('app/(tabs)/crew.tsx');
const plan = read('components/crew/CrewPlanTab.tsx');
const chip = read('components/FreshnessChip.tsx');
const expenses = read('components/CrewExpenses.tsx');

describe('crew header', () => {
  it('opens the crew switcher from the title, with no separate button', () => {
    expect(screen).toMatch(/onTitlePress=\{\(\) => \{\s*setSwitcherMode\('list'\);\s*setSwitcherOpen\(true\);\s*\}\}/);
    expect(screen).toContain('titleAccessibilityLabel={`${crew.name}. Switch, create or join a crew`}');
    expect(screen).not.toContain('crew-action-switcher');
    expect(screen).not.toContain('switcherButton');
  });

  it('shows the meta row only with a totem or low power, and keeps the freshness chip out of it', () => {
    expect(screen).toContain('const showMetaRow = hasTotem || lowPowerMode;');
    expect(screen).toMatch(/\{showMetaRow \? \(\s*<View style=\{styles\.crewMetaRow\}>/);
    const start = screen.indexOf('<View style={[styles.crewChrome]}>');
    const chrome = screen.slice(start, screen.indexOf('<View style={tabBodyStyle}>', start));
    expect(chrome).toContain('<LowPowerIndicator />');
    expect(chrome).not.toContain('<FreshnessChip');
  });

  it('puts the freshness chip in the note slot only when there is no stale row', () => {
    expect(screen).toMatch(/<StaleRow[\s\S]*?\/>\s*\) : \(\s*<FreshnessChip surface="crew" onlyWhenNotable frozen=\{readOnly\} \/>\s*\);/);
    expect(chip).toContain('if (onlyWhenNotable && !signalIsNotable(signal, pendingSync, frozen)) return null;');
  });

  it('offers no solo-crew invite on an archived festival', () => {
    expect(screen).toMatch(/const inviteCard =\s*!readOnly && members\.length <= 1 && crew\.inviteCode \?/);
  });
});

describe('Plan tab', () => {
  it('has one comparison: Compare schedules, not Overlap', () => {
    expect(screen).not.toMatch(/crew-action-overlap|showOverlap|overlapError|loadOverlap/);
    expect(plan).toContain('testID="crew-action-compare-grid"');
  });

  it('draws no jump chips, whatever the counts', () => {
    expect(plan).not.toMatch(/plan-index|planIndex/);
    expect(read('components/crew/styles.ts')).not.toContain('planIndex');
  });

  it('hides Share offline on an archived festival', () => {
    expect(plan).toMatch(/\{readOnly \? null : \(\s*<AppPressable\s+testID="crew-action-share-plan-planning"/);
  });

  it('hides an empty section only when the festival is archived and its load finished', () => {
    expect(plan).toContain("readOnly && sectionStatus[key] === 'loaded' && rows === 0");
    for (const [key, list, component, end] of [
      ['polls', 'polls', 'CrewPolls', 'const right ='],
      ['packing', 'packingItems', 'CrewPacking', "{hideSection('rides', "],
      ['rides', 'rideOffers', 'CrewRides', '<CrewSection>'],
    ] as const) {
      expect(plan).toContain(`useCrewStore((s) => s.${list}.length)`);
      const start = plan.indexOf(`{hideSection('${key}', `);
      expect(plan.indexOf(end)).toBeGreaterThan(start);
      const section = plan.slice(start, plan.indexOf(end));
      expect(section).toContain(`<${component}`);
      expect(section).toContain('? null : (');
      expect(section).toContain('<SectionLabel');
    }
  });
});

describe('crew lists on an archived festival', () => {
  it.each([
    ['CrewPolls', 'polls'],
    ['CrewPacking', 'visibleItems'],
    ['CrewRides', 'visibleOffers'],
  ])('%s renders nothing only when its load finished with no rows', (name, list) => {
    const src = read(`components/${name}.tsx`);
    const rule = `if (readOnly && status === 'loaded' && ${list}.length === 0) return null;`;
    expect(src).toContain(rule);
    // An early return above a hook would break the hook order.
    expect(src.slice(src.indexOf(rule))).not.toMatch(/ = use(State|Ref|Effect|Memo|CrewStore|FormShown)\(/);
  });

  it('Money shows one line under its title when its load finished with no expenses', () => {
    expect(expenses).toMatch(
      /if \(readOnly && status === 'loaded' && expenses\.length === 0\) \{\s*return \(\s*<View style=\{styles\.container\}>\s*\{head\}\s*<Text style=\{styles\.empty\}>No expenses were added\.<\/Text>\s*<\/View>\s*\);/,
    );
  });

  it('Money says what it does while a live crew has no expenses', () => {
    expect(expenses).toMatch(/>No expenses yet\.<\/Text>\s*<Text style=\{styles\.fieldLabel\}>\{crewFormCopy\.expense\.emptyHint\}<\/Text>/);
  });

  it('Money names the currency only next to amounts', () => {
    expect(expenses).toMatch(/\) : expenses\.length > 0 \? \(\s*<Text style=\{styles\.splitHint\}>Amounts in \{currency\}<\/Text>\s*\) : null\}/);
  });
});

describe('festival links', () => {
  it('Settle up opens the Money tab', () => {
    expect(read('components/PhaseHomeActions.tsx')).toContain("href: '/(tabs)/crew?tab=money'");
  });

  it('says Take this crew to another festival in plain words, not Reform', () => {
    expect(screen).toContain('title="Choose a festival"');
    expect(screen).toContain("'Your new crew is ready'");
    expect(screen).toContain('"Couldn\'t start the new crew"');
    expect(screen).not.toMatch(/Reform crew|Crew reformed|reform this crew for/);
  });
});

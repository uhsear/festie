import { describe, it, expect } from 'vitest';
import { read } from './read-source';

describe('Now & Next lead object (DP-37)', () => {
  const src = read('components/NowSurface.tsx');
  it('draws the set name at heading in ink, with the stage colour on a rail, and the next countdown at display-xl, tabular', () => {
    expect(src).toContain("artist: { ...typeStyle('heading'), color: t.colors.text.primary }");
    expect(src).not.toMatch(/s\.artist, stageColor/);
    expect(src).toContain('rail: { position:');
    expect(src).toContain("typeStyle('display-xl', undefined, { tabular: true })");
  });
  it('labels the pre-festival section Coming up and takes its copy from the shared helper', () => {
    expect(src).toContain('COPY.nowNext.comingUp');
    expect(src).toContain('festivalStartCopy(startsAt, startsAtTimed, nowMs, timeZone)');
  });
  it('counts down before the festival and shows a card with the Wrap icon after it, not a thumbnail', () => {
    expect(src).toContain("typeStyle('display-lg', undefined, { tabular: true })");
    expect(src).toContain('icon={CONCEPT_IONICON.wrap}');
    expect(src).not.toMatch(/WrapThumb|wrapThumb|festivalTint/);
  });
  it('never prints the festival name inside the hero', () => {
    expect(src).not.toContain('festivalName');
  });
  it('drops the Now heading after the festival and makes the wrap title the header', () => {
    expect(src).toMatch(/\{phase === 'after' \? null : \(\s*<View style=\{s\.headingRow\}>/);
    expect(src).toMatch(/<Quiet\s+heading\s+icon=\{CONCEPT_IONICON\.wrap\}\s+title="That's a wrap"/);
    expect(src).toContain("accessibilityRole={heading ? 'header' : undefined}");
  });
  it('fills one button after the festival: Settle up while money is owed, else the Wrap', () => {
    const screen = read('app/festival-mode.tsx');
    // A balance that is still loading or failed is null, and never counts as owed or settled.
    expect(screen).toContain('const moneyOwed = balance !== null && Math.abs(balance) > 0.01;');
    expect(screen.match(/moneyOwed=\{moneyOwed\}/g)).toHaveLength(2);
    expect(screen).toMatch(/balance=\{balance\}\s/);
    expect(src).toContain("<Button label={COPY.wrap.open} variant={moneyOwed ? 'secondary' : 'primary'} onPress={onWrap} />");
    expect(src).toContain('{moneyOwed ? <Button label="Settle up" onPress={onSettle} /> : null}');
    expect(src).toContain('{wrapUpBalanceLine(balance, balanceFailed)}');
  });
});

describe('Now & Next live handoff (DP-50)', () => {
  it('fades the card in at the medium duration, gated by Reduce Motion', () => {
    const src = read('components/SetChangeEnter.tsx');
    expect(src).toContain('FadeIn.duration(motionDuration.med)');
    expect(src).toMatch(/if \(reduceMotion\) return <>\{children\}<\/>/);
  });
  it('keys each card by set id so a set change replays the entrance', () => {
    expect(read('components/NowSurface.tsx')).toContain('<SetChangeEnter key={set.id}>');
    expect(read('components/NowSurface.tsx')).toContain('<SetChangeEnter key={next.set.id}>');
    expect(read('components/NowNextStrip.tsx')).toContain('<SetChangeEnter key={focus.set.id}>');
  });
});

describe('Now & Next strip concurrent live sets', () => {
  const src = read('components/NowNextStrip.tsx');
  it('leads with one set and folds the rest into a count', () => {
    expect(src).toContain('const nowSet = current[0];');
    expect(src).toContain('`+${current.length - 1} more live`');
    expect(src).toContain('testID="now-next-more"');
  });
  it('passes empty picks, not none, so it never reads the whole lineup', () => {
    expect(src).toContain('selectNowNext({ sets, days, picks: picks ?? {}, nowMs, timeZone, upcomingLimit: 1 })');
  });
  it('announces the count in the accessibility label', () => {
    expect(src).toContain("${moreLabel ? ` ${moreLabel}.` : ''} Open Now & Next.");
  });
});

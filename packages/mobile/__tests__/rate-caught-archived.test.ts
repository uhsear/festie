import { describe, it, expect } from 'vitest';
import { read } from './read-source';

// The server answers 409 to every rating and caught mark on an archived festival, so no screen may offer one.
describe('rating controls on an archived festival', () => {
  const rate = read('app/rate.tsx');
  const caught = read('app/caught.tsx');

  it.each([
    ['app/rate.tsx', 'useFestivalArchivedById(festivalId)'],
    ['app/caught.tsx', 'useFestivalArchivedById(festivalId)'],
    ['components/RateNightBanner.tsx', 'useFestivalReadOnly()'],
    ['components/AccountHistorySection.tsx', 'useFestivalReadOnly()'],
  ])('%s reads the archived state', (file, check) => {
    expect(read(file)).toContain(check);
  });

  it('rate says ratings are closed before it looks for sets to rate', () => {
    expect(rate).toMatch(/if \(archived\) \{[\s\S]*?title="This festival is archived"/);
    expect(rate.indexOf('if (archived) {')).toBeLessThan(rate.indexOf('Nothing to rate at'));
  });

  it('both screens keep loading while the archived state is unknown', () => {
    expect(rate).toContain('if (!data || archived === undefined) return loadingView;');
    expect(caught).toContain('if (!data || !checklist || archived === undefined) return loadingView;');
  });

  it('caught swaps the row, the hint and the add panel for read-only text', () => {
    expect(caught).toMatch(/\{archived \? \(\s*<Text[^>]*>\s*\{archivedMark\(item\)\}\s*<\/Text>\s*\) : /);
    expect(caught).toMatch(/\{!archived && item\.started && [^?]*\? \(\s*<RowRating/);
    // RowRating is the one place of the screen with the five steps, and AddPanel the one with the search.
    expect(caught.match(/<RowRating\b/g)).toHaveLength(1);
    expect(caught.match(/<RatingButtons\b/g)).toHaveLength(1);
    expect(caught.indexOf('<RatingButtons')).toBeGreaterThan(caught.indexOf('function RowRating('));
    expect(caught).not.toContain('rateHint');
    expect(caught).toMatch(/\{archived \? null : \(\s*<AddPanel/);
  });

  it('the set sheet and the crew wrap stop asking for ratings', () => {
    expect(read('app/set/[setId].tsx')).toMatch(/currentFestival && !readOnly && hasSetStarted\([^)]*\) \? \([\s\S]{0,200}Rate this set/);
    expect(read('app/wrap.tsx')).toMatch(/hasData && archived === false \? \(\s*<Text[^>]*>\{CREW_SHARE_LOCKED\}/);
  });

  it('the picks banner and the account shortcut drop their Rate action', () => {
    expect(read('components/RateNightBanner.tsx')).toMatch(/const eligible = [^;]*!readOnly/);
    expect(read('components/AccountHistorySection.tsx')).toMatch(/!readOnly && \['live', 'post'\]/);
  });
});

describe('What you caught on the phone', () => {
  const caught = read('app/caught.tsx');
  const rowRating = caught.slice(caught.indexOf('function RowRating('), caught.indexOf('function AddPanel('));

  it('folds a rating to a pill, and a tap on the pill opens the five steps again', () => {
    expect(rowRating).toContain('useState(rating === null)');
    expect(rowRating).toContain('const steps = picking || rating === null;');
    expect(rowRating).toMatch(/onRated=\{\(n\) => \{\s*setTouched\(true\);\s*setPicking\(false\);\s*onRated\(n\);/);
    expect(rowRating).toMatch(/accessibilityLabel=\{ratingPillLabel\(name, label\)\}\s*onPress=\{\(\) => \{\s*setTouched\(true\);\s*setPicking\(true\);/);
    expect(rowRating).toContain('focusNode(pillRef.current)');
  });

  it('draws the sign of the pill from the shared table', () => {
    expect(rowRating).toContain('<Sign name={RATING_SIGN[rating]!}');
  });

  it('keeps a rating in the list data, so a row that scrolls away and back still has it', () => {
    expect(caught).toContain('onRated={(rating) => {\n                putRating(item.setId, rating);');
    expect(caught).toContain('onCleared={() => putRating(item.setId, null)}');
  });

  it('folds a day behind a button that says its count and if it is open', () => {
    expect(caught).toContain('data: open ? d.rows : []');
    expect(caught).toMatch(/<Row\s+ref=\{ref\}\s+style=\{styles\.day\}\s+onPress=\{onToggle\}\s+expanded=\{open\}/);
    expect(caught).toContain("${count === 1 ? 'set' : 'sets'}`}");
  });
});

describe('a rating the server refuses, on the phone', () => {
  it('puts the old one back and says so', () => {
    const src = read('components/RatingButtons.tsx');
    const press = src.slice(src.indexOf('const handlePress'), src.indexOf('const saveMemory'));
    expect(press).toMatch(/catch \(e\) \{[^]*setCurrent\(prev\);[^]*setSaveError\(mapErrorToUserMessage\(/);
    // The list and the count learn of a rating only once it is saved.
    expect(press).toMatch(/while \(saved !== wanted\.current\) \{[^}]*await rateSet\([^}]*\}\s*if \(saved == null\) onCleared\?\.\(\);\s*else onRated\?\.\(saved\);/);
  });

  it('drops a list that was asked for before the last mark or rating', () => {
    const src = read('app/caught.tsx');
    expect(src).toMatch(/const before = changes\.current;\s*fetchWrap\(/);
    expect(src).toContain('if (changes.current === before) setData(res);');
    expect(src.match(/changes\.current \+= 1;\s*setData\(/g)).toHaveLength(2);
  });
});

describe('what the rate screen, the wrap and the picks banner offer', () => {
  it.each(['app/rate.tsx', 'app/wrap.tsx', 'components/RateNightBanner.tsx'])('%s counts the sets added without a pick', (file) => {
    expect(read(file)).toMatch(/selectSetsToRate\(\[\.\.\.(\w+)\.planned, \.\.\.\(\1\.caughtExtra \?\? \[\]\)\], \1\.festival\)/);
  });

  it('the rate screen opens a set already marked as seen on its five steps', () => {
    expect(read('app/rate.tsx')).toContain('const five = step.five || data?.sets[index]?.caught === true;');
  });
});

// A set at 12:30 AM stands in Friday's list and starts on Saturday. Beside its time every line says Saturday.
// The whole expression is compared, so a lost space between the day and the time fails too.
describe('the day beside a start time', () => {
  it.each([
    // caughtRows.test.ts in shared checks the words of rateWhen and startDayLabel.
    ['app/rate.tsx', 'const when = rateWhen(set, data.festival.days);', '<Text style={styles.quiet}>{when}</Text>'],
    ['app/caught.tsx', 'words={setRowWords(set, { stageName: stage?.name, separator: b2bSeparator, day: startDayLabel(set, lineupDays) })}'],
    [
      'components/ClashCards.tsx',
      'const dayLabel = day && dayOfStart(day, latest.set.startTime).label;',
      "const topLine = [dayLabel, atLabel, meta].filter(Boolean).join(' · ');",
    ],
    [
      'components/CrewPolls.tsx',
      'const day = days[dayIndex] && dayOfStart(days[dayIndex], startTime);',
      'accessibilityLabel={`Timeslot ${dayLabel(slot.dayIndex, slot.startTime)} ${formatTime(slot.startTime)}, ${slot.sets.length} sets`}',
      '{dayLabel(selectedSlot.dayIndex, selectedSlot.startTime)} · {formatTime(selectedSlot.startTime)} — change',
    ],
    [
      'components/PlanQRScan.tsx',
      "return [day && dayOfStart(day, set.startTime).label, formatTime(set.startTime), stage, PRIORITY_LABELS[priority]].filter(Boolean).join(' · ');",
    ],
    ['components/AlsoPickedSection.tsx', 'day ? dayRowLabel(dayOfStart(day, set.startTime)) : undefined,'],
    ['components/DiscoverRow.tsx', 'const day = listed && dayOfStart(listed, set.startTime);'],
  ])('%s names the day the set starts on', (file, ...lines) => {
    const source = read(file);
    for (const line of lines) expect(source).toContain(line);
  });
});

// The page said "Added" and then "Couldn't save that" for one tap.
describe('the message after an add or a remove', () => {
  it('waits for the save', () => {
    const caught = read('app/caught.tsx');
    expect(caught).toContain('markCaught(setId, next, userId).then(onSaved).catch(');
    expect(caught.match(/\(\) =>\s*useUIStore\.getState\(\)\.showToast\(`(?:Added|Removed) /g)).toHaveLength(2);
  });
});

// Growing halves in a row made Android stretch the control to the full width, and the set's name was gone.
describe('the Saw it control beside a set name', () => {
  const toggle = read('components/SeenToggle.tsx');

  it('grows only at large text, when it has its own line', () => {
    expect(toggle.match(/largeText && styles\.halfFill/g)).toHaveLength(2);
    expect(toggle).not.toMatch(/ {2}half: \{[^}]*flexGrow/);
  });
});

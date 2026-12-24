import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Source-level guards: mobile tests run in plain node with no RN render harness.
const read = (f: string) => readFileSync(join(__dirname, f), 'utf8');

describe('schedule view primitives (T18 MB0)', () => {
  it('SetCardMobile conflict styles use the clash token, not coral', () => {
    const src = read('SetCardMobile.tsx');
    expect(src).toContain('colors.clash');
    const conflictStyles = src.slice(src.indexOf('conflictBadge: {'), src.indexOf('footer: {'));
    expect(conflictStyles).not.toContain('accent.coral');
  });
  it('set card and set sheet keep the testIDs the iOS Maestro artist-sheet flow taps', () => {
    expect(read('SetCardMobile.tsx')).toContain('testID={`set-card-${set.id}`}');
    const sheet = readFileSync(join(__dirname, '..', 'app', 'set', '[setId].tsx'), 'utf8');
    expect(sheet).toContain('testID="set-sheet"');
    expect(read('set-detail/CloseButton.tsx')).toContain('testID="set-sheet-close"');
  });
  it('TBASection groups by stage', () => {
    expect(read('TBASection.tsx')).toContain('groupUntimedByStage(');
  });
  it('ClashHatch draws with react-native-svg', () => {
    expect(read('ClashHatch.tsx')).toContain("from 'react-native-svg'");
  });
});

describe('uniform cards with no set times', () => {
  it('the cards list never withholds its rows, so every set keeps its card and pick row', () => {
    const src = read('schedule/ScheduleCardsView.tsx');
    expect(src).toContain('data={rows}');
    expect(src).toContain('<SetTimesBanner hPad={hPad} />');
    expect(src).not.toMatch(/LineupFlyer|flyer/);
  });
});

describe('Cards in columns on a wide screen', () => {
  const tab = readFileSync(join(__dirname, '..', 'app', '(tabs)', 'index.tsx'), 'utf8');
  it('joins cards after the rows are reused, and draws a card the same way alone or in a row', () => {
    expect(tab.indexOf('chunkCells(rows, cols, ')).toBeGreaterThan(tab.indexOf('useStableValue(nextRows, reuseRows)'));
    expect(tab).toContain('rows={gridRows}');
    expect(tab.match(/<SetRow\b/g)).toHaveLength(1);
    expect(tab.match(/<EntryRow\b/g)).toHaveLength(1);
    expect(tab.match(/renderCard\((cell|item)\)/g)).toEqual(['renderCard(cell)', 'renderCard(item)']);
  });
  it('fills a short row with empty cells and leaves a shorter card at its own height', () => {
    expect(tab).toContain('Array.from({ length: cols - item.items.length }');
    expect(read('schedule/styles.ts')).toMatch(/cellRow: \{[^}]*alignItems: 'flex-start',/);
  });
});

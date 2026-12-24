// Source-level guards for the mobile clash cards. Mobile vitest runs in plain
// node with no RN renderer, so these read the file directly.
import fs from 'node:fs';
import path from 'node:path';

const src = fs.readFileSync(path.join(__dirname, '..', 'components/ClashCards.tsx'), 'utf8');

describe('ClashCards (source-level guards)', () => {
  it('resolves clashes through the shared hook with Undo, Suggested and typeStyle', () => {
    expect(src).toContain('useClashResolver');
    expect(src).toContain('COPY.clash.undo');
    expect(src).toContain('COPY.clash.suggested');
    expect(src).toContain('typeStyle(');
  });

  it('keeps no transitive import and no old prompt copy', () => {
    expect(src).not.toContain('socket.io-client');
    expect(src).not.toContain("'Tap to decide'");
  });

  it('folds to the first clash still to come, and opens from the clash chip', () => {
    expect(src).toContain('groups.find((g) => g.picks.some((p) => p.endMs > now)) ?? groups[0]');
    expect(src).toContain('const shown = open ? groups : next ? [next] : [];');
    expect(src).toContain('{shown.map((group) => (');
    expect(src).toContain('{groups.length > 1 ? (');
    expect(src).toContain("open ? 'Show fewer' : `Show all ${clashChip(groups.length)}`");
    expect(src).toContain("if (show === 'clashes' && !open) setOpen(true);");
    expect(src).toContain('{clashCount(groups.length)}');
  });

  it('puts a short Keep with its full spoken label beside the details, not inside', () => {
    expect(src).toContain('label="Keep"');
    expect(src).toContain('filled={recommended}');
    expect(src).toContain("a11y={`Keep ${name} and remove the other ${otherCount === 1 ? 'pick' : `${otherCount} picks`}`}");
    expect(src).not.toContain('label={`Keep ${name}`}');
    const row = src.slice(src.indexOf('style={styles.clashActDetails}'));
    expect(row.indexOf('</AppPressable>')).toBeGreaterThan(0);
    expect(row.indexOf('</AppPressable>')).toBeLessThan(row.indexOf('label="Keep"'));
  });

  it('pauses the undo timer while Undo has focus and restarts it on blur', () => {
    expect(src).toContain('onFocus={clearTimer}');
    expect(src).toMatch(/onBlur=\{\(\) => \{\s*clearTimer\(\);\s*hideBarLater\(\);/);
  });
});

describe('ClashCards on a wide screen (source-level guards)', () => {
  it('puts the acts two to a line when two fit, so an odd act stays half width', () => {
    expect(src).toContain('const wide = useColumns(280) > 1;');
    expect(src).toContain('style={[styles.clashActList, wide && styles.clashActListWide]}');
    expect(src).toContain('style={[styles.clashActRow, wide && styles.clashActRowWide]}');
    expect(src).toMatch(/clashActRowWide: \{\s*width: '48%',\s*\}/);
  });
});

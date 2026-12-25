// SheetShell draws the X, so a sheet needs no button of its own that only closes.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..');
// Not read-source: it joins a split screen's parts, which would count one sheet twice.
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');
const sheets = ['app', 'components']
  .flatMap((dir) => readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' }).map((f) => `${dir}/${f.replaceAll('\\', '/')}`))
  .filter((f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx') && read(f).includes('<SheetShell'));

// Cancel stays only beside a real confirm.
const CANCEL_BESIDE_CONFIRM: Record<string, number> = {
  'components/HandOverSheet.tsx': 1,
  'components/crew/MemberSafetySheet.tsx': 2,
};
const CLOSE_ONLY = /<Button\b[^>]*onPress=\{(?:onClose|close|\(\) => set\w*Open\(false\))\}/g;

describe('sheet close controls', () => {
  it('finds the sheets', () => {
    expect(sheets).toContain('components/InviteQRSheet.tsx');
    expect(sheets).toContain('components/manage/FestivalLinkQRSheet.tsx');
    expect(sheets.length).toBeGreaterThanOrEqual(10);
  });

  it.each(sheets)('%s has no button that only closes', (file) => {
    expect(read(file).match(CLOSE_ONLY) ?? []).toHaveLength(CANCEL_BESIDE_CONFIRM[file] ?? 0);
  });

  it.each(sheets)('%s does not name the X Cancel', (file) => {
    expect(read(file)).not.toContain('backdropLabel="Cancel"');
  });

  it('a busy hand over refuses every close', () => {
    expect(read('components/HandOverSheet.tsx')).toMatch(/const close = \(\) => \{\s*if \(busy\) return;/);
  });

  it.each(['components/InviteQRSheet.tsx', 'components/manage/FestivalLinkQRSheet.tsx'])('%s sizes the code from the window width', (file) => {
    const src = read(file);
    expect(src).toContain('const { width } = useWindowDimensions();');
    expect(src).toContain('Math.min(300, width - 2 * t.spacing[5] - 2 * t.spacing[4])');
  });

  it('has the invite code spoken sign by sign', () => {
    expect(read('components/InviteQRSheet.tsx')).toContain("accessibilityLabel={`Invite code ${[...code].join(' ')}`}");
  });

  it('marks the chosen report reason with a radio icon', () => {
    const src = read('components/crew/MemberSafetySheet.tsx');
    expect(src).toContain("name={reason === r ? 'radio-button-on' : 'radio-button-off'}");
  });
});

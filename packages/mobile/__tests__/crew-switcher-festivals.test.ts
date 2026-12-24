import { describe, expect, it } from 'vitest';
import { read } from './read-source';

describe('crew switcher festival headings', () => {
  const sheet = read('components/CrewSwitcherSheet.tsx');

  it('groups crews with the archived and the current festival, not the active list alone', () => {
    expect(sheet).toContain('const all = mergeFestivals(festivals, archivedFestivals, currentFestival);');
    expect(sheet).toContain('s.archivedFestivals');
  });

  it('gives the unknown group a heading only beside another group', () => {
    expect(sheet).toContain("(list.length > 1 ? 'Other festivals' : null)");
  });

  it('loads archived festivals on open only, so an unknown festival cannot loop', () => {
    expect(sheet).toMatch(/loadArchivedFestivals\(\)\.catch\([^\n]*captureException[^\n]*\n[^}]*\}\s*\}, \[visible\]\);/);
  });
});

describe('crew sheet forms and titles', () => {
  const sheet = read('components/CrewSwitcherSheet.tsx');

  it.each(['CrewSwitcherSheet', 'HandOverSheet', 'InviteQRSheet', 'manage/FestivalLinkQRSheet'])('%s reads its title as a heading', (name) => {
    expect(read(`components/${name}.tsx`)).toMatch(/<Text style=\{styles\.title\} accessibilityRole="header"/);
  });

  it('reads each festival group as a heading', () => {
    expect(sheet).toMatch(/<Text style=\{styles\.sectionLabel\} accessibilityRole="header"/);
  });

  it('focuses the crew name here, but on the crew page only when asked to', () => {
    expect(sheet).toContain('<CreateCrewForm onCreated={onClose} autoFocus />');
    expect(read('components/crew/CrewNoCrewView.tsx')).toContain("<CreateCrewForm autoFocus={pendingStart === 'create'} />");
  });

  it('goes back to the list on close too, so the next open does not mount a focused form first', () => {
    expect(sheet).toMatch(/useEffect\(\(\) => \{\s*(?:\/\/[^\n]*\n\s*)*setMode\(initialMode\);/);
  });

  it('gives the missing name as the button hint only', () => {
    const form = read('components/CreateCrewForm.tsx');
    expect(form.match(/\{disabledReason\}/g)).toBeNull();
    expect(form).toContain('accessibilityHint={!canSubmit && !busy ? (disabledReason ?? undefined) : undefined}');
  });
});

describe('crew switcher at large text', () => {
  const sheet = read('components/CrewSwitcherSheet.tsx');

  it('stacks the footer buttons and caps their labels, so the pills do not grow into circles', () => {
    expect(sheet).toContain('style={[styles.footer, largeText && styles.footerStacked]}');
    expect(sheet).toMatch(/footerStacked: \{\s*flexDirection: 'column',/);
    for (const label of ['Create crew', 'Join with code']) {
      const button = sheet.split('\n').find((line) => line.includes(`<Button label="${label}"`));
      expect(button, label).toContain('style={!largeText && styles.footerButton}');
      expect(button, label).toContain('maxFontSizeMultiplier={MAX_FONT_SCALE}');
    }
  });

  it('names the X for what it does', () => {
    expect(sheet).toContain('backdropLabel="Close"');
  });
});

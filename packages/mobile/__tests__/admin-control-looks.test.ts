import { describe, it, expect } from 'vitest';
import { read } from './read-source';

// Source-level guards for the shared look of admin chips, fields and danger buttons (no RN renderer in mobile vitest).

describe('admin control looks', () => {
  it.each([
    ['app/admin/organization-detail.tsx', 2],
    ['app/admin/users.tsx', 1],
    ['app/admin/publish-requests.tsx', 1],
    ['components/admin/SelectionBar.tsx', 1],
  ])('%s draws the buttons that only open a confirm step quiet, with red words', (file, count) => {
    const src = read(file);
    expect(src).not.toContain('variant="danger"');
    expect(src.match(/variant="dangerOutline"|variant="quiet" tone="danger"/g)).toHaveLength(count);
  });

  it.each([
    ...['artists', 'festival-announcements', 'festival-links', 'organizations', 'audit', 'analytics', 'reports', 'festival-preview'].map(
      (name) => `app/admin/${name}.tsx`,
    ),
    'components/admin/festival-edit/AnnouncedNamesSection.tsx',
  ])('%s takes its filter chips from FilterChip', (file) => {
    const src = read(file);
    expect(src).toContain('<FilterChip');
    expect(src).not.toMatch(/\b(chip|chipActive|filterPill|scopeBtn): \{/);
  });

  it('the announced-name radio chips report checked, not selected', () => {
    const src = read('components/admin/festival-edit/AnnouncedNamesSection.tsx');
    expect(src).toMatch(/accessibilityRole="radio"\s*accessibilityLabel=\{[^\n]*\s*accessibilityState=\{\{ checked: /);
  });

  it('a FilterChip is a filled pill behind its label, so Android does not clip it', () => {
    const src = read('components/admin/FilterChip.tsx');
    expect(src).toMatch(/chipBg: \{[^}]*borderRadius: t\.radii\.pill[^}]*backgroundColor: t\.colors\.bg\.secondary/);
    expect(src).toContain('pointerEvents="none"');
  });

  it('select rows and the audit search sit on the same fill as text fields', () => {
    for (const file of ['components/admin/AdminFields.tsx', 'app/admin/audit.tsx']) {
      expect(read(file), file).toMatch(/\n {2}input: \{[^}]*backgroundColor: t\.colors\.bg\.input/);
    }
  });

  it('the lineup import primary step has its own row below the two helpers', () => {
    const src = read('app/admin/lineup-import.tsx');
    expect(src).toMatch(/label="Export lineup CSV"[^<]*\/>\s*<\/View>\s*<Button\s+label="Next: match columns"/);
    expect(src).toMatch(/helperBtn: \{ flexGrow: 1 \}/);
  });

  it('admin Find lists what it searches in a hint, which wraps, not in a clipped placeholder', () => {
    const src = read('app/admin/index.tsx');
    expect(src).toMatch(/label="Find"[\s\S]{0,300}hint="[^"]*invite codes"/);
    expect(src).not.toContain('placeholder="Festival, artist');
  });

  it('admin Find looks like a search field: a hidden magnifier and a short placeholder', () => {
    const src = read('app/admin/index.tsx');
    const field = src.slice(src.indexOf('label="Find"'), src.indexOf('findResults.length > 0 ?'));
    expect(field).toContain('placeholder="Search everything"');
    expect(field).toMatch(/leading=\{\s*<Ionicons\s+name="search"[^>]*accessibilityElementsHidden/);
    expect(read('components/admin/AdminFields.tsx')).toMatch(/leading=\{leading\}\s+rowStyle=\{leading \? styles\.fieldInput : undefined\}/);
  });

  it('an empty audit log says so once, and one entry is singular', () => {
    const src = read('app/admin/audit.tsx');
    expect(src).not.toContain("'No entries'");
    expect(src).toContain('{entries.length > 0 ? (');
    expect(src).toContain("pluralize(entries.length, 'entry', 'entries')");
    expect(src).toContain("total === 1 ? 'entry' : 'entries'");
  });
});

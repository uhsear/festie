import { describe, it, expect } from 'vitest';
import { read } from './read-source';

// Source-level guards for design sweep round 4, mobile admin core screens (no RN renderer in mobile vitest).

const admin = (name: string) => read(`app/admin/${name}.tsx`);

describe('admin core r4', () => {
  it('reports wraps its action buttons so they do not clip at large font scale', () => {
    const src = admin('reports');
    expect(src).toMatch(/actions: \{[^}]*flexWrap: 'wrap'/);
    expect(src).toMatch(/flexBtn: \{[^}]*minWidth/);
  });
  it.each(['crews', 'reports', 'organization-detail'])('%s keeps its banner off the header hairline', (name) => {
    expect(admin(name)).toMatch(/bannerFixed: \{[^}]*marginTop: t\.spacing\[2\]/);
  });
  it('user detail marks the title as a header and separates its rows', () => {
    const src = admin('user-detail');
    expect(src).toContain('style={styles.title} accessibilityRole="header"');
    expect(src).toContain('styles.rowDivider');
    expect(src).toMatch(/detailRow: \{[^}]*paddingVertical/);
  });
  it('organization detail lets invite emails wrap, shows member emails and labels the add-member form', () => {
    const src = admin('organization-detail');
    expect(src).not.toContain('numberOfLines');
    expect(src).toContain('{m.email ?');
    expect(src).toContain('Add them again to send a new one.');
    expect(src).toContain('<SectionLabel>Add a member</SectionLabel>');
    expect(src).toContain('accessibilityRole="radiogroup"');
    expect(src).toContain('f.published ?');
  });
});

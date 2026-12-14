import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// R3gaps-22/23: coral text on a coral tint is 3.9:1 in Stage, and glass-border fields are ~1.2:1.
const root = fileURLToPath(new URL('../../', import.meta.url));
const files = [
  'components/admin/adminStyles.ts',
  'components/admin/FestivalEditForm.tsx',
  'components/admin/AdminFestivals.tsx',
  'routes/manage.tsx',
  'components/admin/AdminUsers.tsx',
  'components/admin/MapNameInput.tsx',
  'components/features/PickConflicts.tsx',
  'components/admin/AdminCrews.tsx',
  'components/admin/AdminAudit.tsx',
  'components/admin/AdminOrganizations.tsx',
  'components/admin/MapZonesPanel.tsx',
  'components/admin/SetEditor.tsx',
  'components/admin/FestivalListRow.tsx',
];
const read = (f: string) => readFileSync(root + f, 'utf8');

describe('admin contrast', () => {
  it.each(files)('%s: no text-accent-coral on a bg-accent-coral/N tint', (f) => {
    const offenders = read(f)
      .split('\n')
      .filter((l) => /bg-accent-coral\/\d+/.test(l) && /(?<![\w-])text-accent-coral(?![\w/-])/.test(l));
    expect(offenders).toEqual([]);
  });

  it('text fields use border-border-input, not border-glass-border', () => {
    const offenders = ['components/admin/adminStyles.ts', 'components/admin/MapNameInput.tsx', 'routes/manage.tsx']
      .flatMap((f) => read(f).split('\n').filter((l) => /(?:<(?:input|select|textarea)\b|INPUT_CLASS =)/.test(l) && l.includes('border-glass-border')));
    expect(offenders).toEqual([]);
    expect(read('components/admin/adminStyles.ts')).toContain('border-border-input');
    expect(read('components/admin/MapNameInput.tsx')).toContain('border-border-input');
  });
});

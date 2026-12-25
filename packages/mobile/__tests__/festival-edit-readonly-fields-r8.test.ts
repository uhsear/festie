// Source-level guards for the read-only and identity-lock props of the festival editor sections (no RN renderer in mobile vitest).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MANAGE_EDIT_COPY } from '@festie/shared/constants/manageEditCopy';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const fields = read('components/admin/festival-edit/FestivalFieldsSection.tsx');
const days = read('components/admin/festival-edit/FestivalDaysSection.tsx');
const stages = read('components/admin/festival-edit/FestivalStagesSection.tsx');
const count = (s: string, needle: string) => s.split(needle).length - 1;

describe('festival editor sections, read-only', () => {
  it('declares readOnly (default false) on all three sections', () => {
    for (const src of [fields, days, stages]) {
      expect(src).toContain('readOnly?: boolean;');
      expect(src).toContain('readOnly = false');
    }
  });

  it('locks every fields-section input', () => {
    expect(count(fields, 'editable={!readOnly')).toBe(3);
    expect(fields).toContain('disabled={readOnly}');
  });

  it('locks every days-section input and hides add, remove and shift', () => {
    expect(count(days, 'editable={!readOnly}')).toBe(4);
    expect(days).toContain('disabled={readOnly}');
    expect(count(days, '{readOnly ? null : (')).toBe(4);
  });

  it('locks the stage inputs and hides add, remove and the pin button', () => {
    expect(count(stages, 'editable={!readOnly}')).toBe(2);
    expect(count(stages, '{readOnly ? null : (')).toBe(2);
    expect(stages).toContain('editingId && !readOnly');
  });
});

describe('festival editor fields section, identity lock', () => {
  it('locks name and location and shows the contact link with a caught failure', () => {
    expect(fields).toContain('identityLocked?: boolean;');
    expect(fields).toContain('identityLocked = false');
    expect(count(fields, 'editable={!readOnly && !identityLocked}')).toBe(2);
    expect(fields).toContain("Linking.openURL('mailto:support@festie.us').catch(");
    expect(fields).toContain('MANAGE_EDIT_COPY.identityLockedHint');
  });

  it('keeps the copy in the shared constants', () => {
    expect(MANAGE_EDIT_COPY.identityLockedHint).toBe('Ask Festie to change the name or location of a published festival.');
    expect(MANAGE_EDIT_COPY.contactFestie).toBe('Contact Festie');
  });
});

describe('festival editor screen, read-only wiring', () => {
  const screen = read('app/admin/festival-edit.tsx');

  it('drops the pointerEvents wrapper so screen readers hear disabled state', () => {
    expect(screen).not.toContain('pointerEvents');
  });

  it('passes readOnly to every section', () => {
    for (const tag of ['FestivalFieldsSection', 'FestivalStagesSection', 'FestivalDaysSection']) {
      const open = screen.indexOf(`<${tag}`);
      expect(open).toBeGreaterThan(-1);
      expect(screen.slice(open, screen.indexOf('/>', open))).toContain('readOnly={readOnly}');
    }
    const names = screen.indexOf('<AnnouncedNamesSection');
    expect(screen.slice(names, screen.indexOf('/>', names))).toContain('readOnly={readOnly}');
  });

  it('locks the identity fields of a published festival for an unverified organization', () => {
    expect(screen).toContain('identityLocked={manage && !!meta?.publishedAt && org?.verified !== true}');
  });

  it('locks the artist inputs and hides their add and remove buttons for a viewer', () => {
    const start = screen.indexOf('const artistInputs');
    const body = screen.slice(start, screen.indexOf('// Stage options', start));
    expect(body).toContain('editable={!readOnly}');
    expect(body).toContain('i > 0 && !readOnly');
    expect(body).toContain('names.length < MAX_ARTISTS_PER_SET && !readOnly');
  });
});

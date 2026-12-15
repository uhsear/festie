import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { read } from './read-source';

// read() folds in a split screen's other parts; this reads exactly one file.
const readOne = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8');

describe('admin festival screens, design sweep r6', () => {
  it('uses AppPressable, not TouchableOpacity, on the admin festival screens', () => {
    for (const file of [
      'app/admin/festival-edit.tsx',
      'app/admin/festival-links.tsx',
      'app/admin/festival-map.tsx',
      'app/admin/artists.tsx',
      'app/admin/artist-review.tsx',
      'app/admin/artist-suggestions.tsx',
      'components/admin/festival-edit/FestivalDaysSection.tsx',
      'components/admin/festival-edit/FestivalStagesSection.tsx',
      'components/admin/festival-map/StageLocationsSection.tsx',
      'components/admin/festival-map/VenueSection.tsx',
      'components/admin/festival-map/SitePlanSection.tsx',
      'components/admin/festival-map/ZonesSection.tsx',
    ]) {
      expect(readOne(file), file).not.toContain('TouchableOpacity');
    }
  });

  it('marks a failed LabeledTextInput with the error border', () => {
    expect(read('components/admin/AdminFields.tsx')).toContain('error ? styles.inputError : null');
  });

  it('keeps the map editor mounted when the reload after a save fails', () => {
    const src = read('app/admin/festival-map.tsx');
    expect(src).toContain('if (loadError && !detail)');
    expect(src).toContain('MAP_SAVED_REFRESH_FAILED_MESSAGE');
  });

  it('blocks map Save on half-placed corners and unapplied coordinates', () => {
    const src = read('app/admin/festival-map.tsx');
    expect(src).toContain('UNFINISHED_SITEPLAN_MESSAGE');
    expect(src).toContain('PENDING_COORDINATES_MESSAGE');
  });

  it('keeps the reject dialog open on failure so the note survives', () => {
    const src = read('app/admin/artist-suggestions.tsx');
    expect(src).toContain("if (kind === 'accept') setAction(null);");
    expect(src).toContain('rejectError');
  });

  it('asks for the reject note in a dialog, not on every review card', () => {
    const src = read('app/admin/artist-review.tsx');
    expect(src).toContain('<PromptDialog');
    expect(src).not.toContain('setNotes');
  });

  it('names each import history Undo button by its date', () => {
    expect(read('app/admin/lineup-import.tsx')).toContain('accessibilityLabel={`Undo import from ${dateTime(h.createdAt)}`}');
  });
});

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
    expect(read('components/admin/AdminFields.tsx')).toContain('invalid={!!error}');
  });

  it('keeps the map editor mounted when the reload after a save fails', () => {
    const src = read('app/admin/festival-map.tsx');
    expect(src).toContain('if (loadError && !detail)');
    expect(src).toContain('MAP_SAVED_REFRESH_FAILED_MESSAGE');
  });

  // The rule itself is tested in shared (adminFestivalTools.test.ts); this pins that Save asks it before the request.
  it('blocks map Save on unapplied corners and coordinates', () => {
    const src = readOne('app/admin/festival-map.tsx');
    expect(src).toMatch(
      /const blocker = mapSaveBlocker\(\{ draftVertices, draftCorners, venueText, stageText \}\);\s+setFormError\(blocker\);\s+if \(blocker\) return;[\s\S]*await api\.put/,
    );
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

describe('festival editor focuses the field an error names', () => {
  it('forwards a field ref through LabeledTextInput and ModalSelect', () => {
    const src = readOne('components/admin/AdminFields.tsx');
    expect(src).toContain('inputRef={fieldRef as Ref<ComponentRef<typeof TextInput>>}');
    expect(src).toContain('<View ref={fieldRef} style={styles.field}>');
  });

  it('forwards a field ref through DateField and TimeField to the picker input', () => {
    const src = readOne('components/admin/AdminFields.tsx');
    expect(src.match(/\bref=\{fieldRef\}/g)).toHaveLength(2);
    expect(src.match(/inputRef=\{fieldRef as Ref<ComponentRef<typeof TextInput>>\}/g)).toHaveLength(2);
    expect(src.match(/fieldRef=\{fieldRef\}/g)).toHaveLength(2);
    const days = readOne('components/admin/festival-edit/FestivalDaysSection.tsx');
    for (const key of ['day:${day.id}:label', 'day:${day.id}:date', 'set:${s.id}:startTime', 'set:${s.id}:endTime']) {
      expect(days).toContain('blockRef(`' + key + '`)');
    }
  });

  it('registers the field refs and focuses the first problem on save and on an issue row', () => {
    const edit = readOne('app/admin/festival-edit.tsx');
    expect(edit).toContain("blockRef(`set:${s.id}:artist`)");
    expect(edit).toContain("scrollToField('festival:location')");
    expect(edit).toContain('openIssue(found[0]!)');
    expect(edit).toContain('(view as { focus?: () => void }).focus?.()');
    expect(readOne('components/admin/festival-edit/FestivalFieldsSection.tsx')).toContain("blockRef('festival:timeZone')");
    expect(readOne('components/admin/festival-edit/FestivalStagesSection.tsx')).toContain('stage:${stage.id}:name');
    expect(readOne('components/admin/festival-edit/FestivalDaysSection.tsx')).toContain('set:${s.id}:stageId');
  });

  it('shows an N changed chip on the day header and names each set card', () => {
    const days = readOne('components/admin/festival-edit/FestivalDaysSection.tsx');
    expect(days).toContain('{dayChanged} changed');
    expect(days).toContain("{s.artist.trim() || 'Artist set'}");
  });
});

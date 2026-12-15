// Source-level guards for the admin festival screens (no RN renderer in mobile vitest).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

describe('admin festival screens', () => {
  it.each(['app/admin/festival-edit.tsx', 'app/admin/festival-map.tsx'])(
    '%s holds header back, swipe and hardware back while edits are unsaved',
    (file) => {
      const src = read(file);
      expect(src).toContain("navigation.addListener('beforeRemove'");
      expect(src).toContain('e.preventDefault()');
      expect(src).toMatch(/gestureEnabled: !(touched|dirty)/);
      expect(src).toContain('allowLeave.current = true');
    },
  );

  it('festival-edit shows errors in the scrolled banner slot, confirms removals and pins Save', () => {
    const src = read('app/admin/festival-edit.tsx');
    expect(src).toContain('setBanner(text ? { text, error: true } : null)');
    expect(src).not.toContain('{formError ?');
    expect(src).toContain('pendingRemove');
    expect(src).toContain('addSetReducer(f, dayId');
    expect(src.indexOf('Save stays on screen')).toBeGreaterThan(src.indexOf('</ScrollView>'));
  });

  it('festival-map maps save and upload errors and confirms the save', () => {
    const src = read('app/admin/festival-map.tsx');
    expect(src).not.toContain('err instanceof Error ? err.message');
    expect(src).toContain('mapErrorToUserMessage(err, "Couldn\'t save the map. Try again.")');
    expect(src).not.toContain('Alert.alert');
    expect(src).toContain("text: 'Map saved.'");
  });

  it('artist-suggestions shows a refresh-failed row when the list already has rows', () => {
    const src = read('app/admin/artist-suggestions.tsx');
    expect(src).toContain("Couldn't refresh the list.");
  });
});

describe('lineup import and map editor review fixes', () => {
  it('lineup-import maps errors, shares columnLetter and guards leaving mid-import', () => {
    const src = read('app/admin/lineup-import.tsx');
    expect(src).not.toContain('err instanceof Error ? err.message');
    expect(src).toContain('mapErrorToUserMessage');
    expect(src).not.toContain('const columnLetter');
    expect(src).toContain("addListener('beforeRemove'");
    expect(src).toContain('hardwareBackPress');
    expect(src).toContain('new TextEncoder().encode(text).length');
    expect(src).toContain('announceForAccessibility');
  });

  it('festival-map sizes the map by screen share and types coordinates for every placement', () => {
    expect(read('components/admin/festival-map/styles.ts')).toContain("height: '38%'");
    expect(read('components/admin/festival-map/styles.ts')).toContain('borderColor: t.colors.border.input');
    expect(read('components/admin/festival-map/ZonesSection.tsx')).toContain('Add point by coordinates');
    expect(read('components/admin/festival-map/AmenitiesSection.tsx')).toContain('Place by coordinates');
    expect(read('components/admin/festival-map/SitePlanSection.tsx')).toContain('Add corner by coordinates');
    expect(read('components/admin/festival-map/SitePlanSection.tsx')).not.toContain('organiser');
  });
});

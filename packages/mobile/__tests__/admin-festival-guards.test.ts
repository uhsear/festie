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
    expect(src).toContain("Alert.alert('Map saved')");
  });

  it('artist-suggestions shows a refresh-failed row when the list already has rows', () => {
    const src = read('app/admin/artist-suggestions.tsx');
    expect(src).toContain("Couldn't refresh the list.");
  });
});

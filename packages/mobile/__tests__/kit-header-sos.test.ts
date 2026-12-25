import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(__dirname, '..', path), 'utf8');

describe('one header, one count and one SOS on the phone', () => {
  it('beats three times for a friend in need, then leaves a still ring, and never moves with Reduce Motion', () => {
    const sos = read('components/SosControl.tsx');
    expect(sos).toMatch(/const BEATS = 3;\s*const BEAT_MS = 700;/);
    expect(sos.match(/withRepeat\(/g)).toHaveLength(1);
    expect(sos).toMatch(/withRepeat\(withTiming\(1, \{ duration: BEAT_MS, [^}]*\}\), BEATS, false\),\s*withTiming\(0,/);
    expect(sos).toMatch(/if \(!alerting \|\| reduceMotion\) \{\s*glow\.value = 0;\s*return;/);
    // The size and the hold are fixed: 64 round, and no press shorter than the shared hold time sends.
    expect(sos).toContain('export const SOS_CONTROL_SIZE = 64;');
    expect(sos).toContain('delayLongPress={SOS_CONTROL.holdMs}');
  });

  it('gives a tab title and a pushed title the same type, and only the crew name the larger one', () => {
    const header = read('components/ScreenHeader.tsx');
    expect(header).toMatch(/\n {2}title: \{\s*\.\.\.typeStyle\('display-sm'\)/);
    expect(header).toMatch(/largeTitle: \{\s*\.\.\.typeStyle\('heading'\)/);
    expect(read('components/HeaderTitle.tsx')).toContain("typeStyle('display-sm')");
    for (const tab of ['index', 'picks', 'map', 'account']) expect(read(`app/(tabs)/${tab}.tsx`), tab).not.toContain('largeTitle');
    expect(read('app/(tabs)/crew.tsx')).toMatch(/title=\{crew\.name\}\s*largeTitle/);
  });

  it('lets a title button take a second line in large text', () => {
    expect(read('components/ScreenHeader.tsx')).toContain('const titleLines = askedLines ?? (largeText ? 2 : 1);');
  });
});

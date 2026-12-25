import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (f: string) => readFileSync(join(__dirname, '..', 'components', f), 'utf8');

describe('T10 share posters ignore OS font size', () => {
  it('ScheduleImagePoster.tsx: every <Text has allowFontScaling={false}', () => {
    const src = read('ScheduleImagePoster.tsx');
    const texts = (src.match(/<Text\b/g) ?? []).length;
    const fixed = (src.match(/allowFontScaling=\{false\}/g) ?? []).length;
    expect(texts).toBeGreaterThan(0);
    expect(fixed).toBe(texts);
  });

  // The frame draws every text of these posters, so a text of their own would be the way around the rule.
  for (const file of ['wrap/WrapCardPoster.tsx', 'CrewWrapPoster.tsx', 'manage/FestivalLinkPoster.tsx']) {
    it(`${file}: draws through ScheduleImagePoster and has no text of its own`, () => {
      const src = read(file);
      expect(src).toContain('<ScheduleImagePoster model={');
      expect(src).not.toMatch(/<(\w*\.)?\w*Text\b/);
    });
  }
});

import { describe, expect, it } from 'vitest';
import { colors } from '../tokens/colors';
import { FESTIE_MARK_PATHS, FESTIE_WORDMARK_PATH } from './festieMark';
import { festieLockupHorizontalLayers, type FestieLockupLayer } from './festieLockup';

describe('festieLockupHorizontalLayers', () => {
  const [mark, word] = festieLockupHorizontalLayers(colors) as [FestieLockupLayer, FestieLockupLayer];

  it('draws the four mark steps, then the wordmark without its F', () => {
    expect(mark.parts.map((p) => p.d)).toEqual(Object.values(FESTIE_MARK_PATHS));
    expect(word.parts).toHaveLength(1);
    expect(word.parts[0]?.fill).toBe(colors.text.primary);
    expect(FESTIE_WORDMARK_PATH.endsWith(word.parts[0]!.d)).toBe(true);
    expect(word.parts[0]?.d.startsWith('M99 ')).toBe(true);
  });

  it('paints every step in ink, the head in the accent and no step in coral', () => {
    expect(mark.parts.slice(0, 3).map((p) => p.fill)).toEqual(Array(3).fill(colors.text.primary));
    expect(mark.parts[3]?.fill).toBe(colors.accent.aqua);
    expect(mark.parts.some((p) => p.fill === colors.accent.coral)).toBe(false);
  });
});

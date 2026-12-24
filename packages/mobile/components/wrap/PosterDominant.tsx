import { Text, StyleSheet } from 'react-native';
import { POSTER } from '@festie/shared/tokens';
import { posterTextSize } from '@festie/shared/utils';
import { posterFont } from '../../hooks/useTokens';

const { font: F, layout: L } = POSTER;

/** Font size and line height of a poster name or title. */
export const posterLine = (fontSize: number) => ({ fontSize, lineHeight: Math.round(fontSize * POSTER.line) });

/**
 * The one dominant typographic object on a share poster, in `ink` on the flag: a short value at
 * POSTER.dominantSize and its label. A title without a value is the label alone. Mirrors web PosterDominant.
 */
export default function PosterDominant({ value, label, ink }: { value?: string; label: string; ink: string }) {
  return (
    <>
      {value ? (
        <Text allowFontScaling={false} style={[s.value, { color: ink }]} numberOfLines={1}>{value}</Text>
      ) : null}
      <Text
        allowFontScaling={false}
        style={[s.label, value ? null : s.alone, posterLine(posterTextSize(label, L.titleWidth, F.label, F.longLabel)), { color: ink }]}
        numberOfLines={value ? 2 : 4}
      >
        {label}
      </Text>
    </>
  );
}

const s = StyleSheet.create({
  value: {
    ...posterFont(POSTER.weight, true),
    position: 'absolute',
    top: L.dominantTop,
    left: L.left,
    width: L.titleWidth,
    height: L.dominantHeight,
    fontSize: POSTER.dominantSize,
    lineHeight: L.dominantHeight,
  },
  label: { ...posterFont(POSTER.weight, true), position: 'absolute', top: L.labelTop, left: L.left, width: L.titleWidth },
  alone: { top: L.headlineTop },
});

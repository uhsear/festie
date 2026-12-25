import { Text, View, useWindowDimensions } from 'react-native';
import { MAX_FONT_SCALE, typeStyle, useTokens } from '../hooks/useTokens';
import DisplayWords from './DisplayWords';

const titleType = typeStyle('display-sm');
/** What Back and one sign leave of the header's width: 44 and 16 on each side, and 4 of air. */
const SIDES = 128;
/** The mean width of a Clash Display letter, in em. */
const LETTER = 0.66;

/**
 * Title node for native (expo-router Stack) headers: Clash Display 20, up to two lines. The bar has a fixed
 * height, so a title that needs its second line keeps its size in large text, and a short one grows up to the
 * text-size cap. React Native ignores minimumFontScale, so a title that shrinks to fit has no readable floor.
 *
 * Uses typeStyle to resolve the weighted font family rather than a raw fontWeight: on Android a numeric
 * weight on top of an already-loaded weighted family triggers synthetic bold, widening glyphs and clipping
 * the trailing character.
 */
export default function HeaderTitle({ children, subtitle }: { children: string; subtitle?: string }) {
  const { colors } = useTokens();
  const { width, fontScale } = useWindowDimensions();
  const room = width - SIDES;
  const grows = children.length * (titleType.fontSize ?? 0) * LETTER * Math.min(fontScale, MAX_FONT_SCALE) <= room;
  const title = (
    <Text
      numberOfLines={subtitle ? 1 : 2}
      allowFontScaling={grows}
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      style={{ ...titleType, color: colors.text.primary, maxWidth: room }}
    >
      <DisplayWords text={children} fontSize={titleType.fontSize} />
    </Text>
  );
  if (!subtitle) return title;
  return (
    <View style={{ alignItems: 'center' }}>
      {title}
      <Text
        numberOfLines={1}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        style={{ ...typeStyle('caption'), color: colors.text.secondary }}
      >
        {subtitle}
      </Text>
    </View>
  );
}

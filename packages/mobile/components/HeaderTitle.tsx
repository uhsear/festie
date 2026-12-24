import { Text, View } from 'react-native';
import { MAX_FONT_SCALE, headerTitleType, typeStyle, useTokens } from '../hooks/useTokens';

/**
 * Title node for native (expo-router Stack) headers. A long name is cut with "…"
 * at the normal size: React Native ignores minimumFontScale, so a title that
 * shrinks to fit has no readable floor. The text-size cap keeps the fixed titles whole.
 * Matches the app's dark header type (see Stack screenOptions in app/_layout.tsx).
 *
 * Uses headerTitleType (typeStyle('label', 600, { brandFace: true })) to resolve SpaceGrotesk_600SemiBold rather than
 * a raw fontWeight:'600' — on Android a numeric weight on top of an already-loaded
 * weighted family triggers synthetic bold, widening glyphs and clipping the trailing
 * character.
 */
export default function HeaderTitle({ children, subtitle }: { children: string; subtitle?: string }) {
  const { colors } = useTokens();
  const title = (
    <Text
      numberOfLines={1}
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      style={{
        color: colors.text.primary,
        ...headerTitleType,
      }}
    >
      {children}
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

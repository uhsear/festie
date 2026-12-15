import { View, Text } from 'react-native';
import AppPressable from '../AppPressable';
import { type PicksOrder } from '@festie/shared/utils';
import { useTokens, typeStyle, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { useStyles } from './styles';

interface PicksOrderRowProps {
  order: PicksOrder;
  setOrderHaptic: (next: PicksOrder) => void;
}

export default function PicksOrderRow({
  order,
  setOrderHaptic,
}: PicksOrderRowProps) {
  const styles = useStyles();
  const t = useTokens();
  return (
<View>
<Text style={{ ...typeStyle('caption', 600), color: t.colors.text.secondary, marginBottom: t.spacing[1] }} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
  Order sets
</Text>
<View style={styles.controlsRow}>
  <View style={styles.segment} accessibilityRole="radiogroup">
    {(['openers', 'headliners'] as const).map((value) => {
      const active = order === value;
      const label = value === 'openers' ? 'Openers first' : 'Headliners first';
      return (
        <AppPressable
          key={value}
          style={[styles.segmentBtn, active && styles.segmentBtnActive]}
          onPress={() => setOrderHaptic(value)}
          activeOpacity={0.8}
          accessibilityRole="radio"
          accessibilityState={{ checked: active }}
          accessibilityLabel={label}
        >
          <Text
            style={[styles.segmentText, active && styles.segmentTextActive]}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
          >
            {label}
          </Text>
        </AppPressable>
      );
    })}
  </View>
</View>
</View>
  );
}

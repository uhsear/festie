import { View, Text } from 'react-native';
import { useCrewDaysIndex } from '@festie/shared/hooks';
import { memberDayChips, memberDaysLine } from '@festie/shared/utils';
import type { FestivalDay } from '@festie/shared/types';
import { makeStyles, typeStyle, MAX_FONT_SCALE } from '../hooks/useTokens';

interface MemberDayChipsProps {
  userId: string;
  name: string;
  days: readonly FestivalDay[];
  /** Role shown first on the same line, such as `Owner`. */
  role?: string;
}

/** One caption line under a member's name: `Owner · Fri, Sun, maybe Sat`. Nothing to tap, so no pills. */
export default function MemberDayChips({ userId, name, days, role }: MemberDayChipsProps) {
  const styles = useStyles();
  const index = useCrewDaysIndex();
  const line = memberDaysLine(index, userId, days);
  const text = [role, line].filter(Boolean).join(' · ');
  if (!text) return null;
  const caption = (
    <Text style={styles.text} maxFontSizeMultiplier={MAX_FONT_SCALE}>
      {text}
    </Text>
  );
  if (!line) return caption;
  const { a11y } = memberDayChips(index, userId, [...days]);
  return (
    <View accessible accessibilityLabel={`${name}: ${a11y}`}>
      {caption}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  text: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
}));

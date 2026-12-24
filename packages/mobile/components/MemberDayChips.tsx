import { Text } from 'react-native';
import { useCrewDaysIndex } from '@festie/shared/hooks';
import { memberDaysLine } from '@festie/shared/utils';
import type { FestivalDay } from '@festie/shared/types';
import { makeStyles, typeStyle, MAX_FONT_SCALE } from '../hooks/useTokens';

interface MemberDayChipsProps {
  userId: string;
  days: readonly FestivalDay[];
  /** Role shown first on the same line, such as `Owner`. */
  role?: string;
}

/** One caption line under a member's name: `Owner · Fri, Sun, maybe Sat`. Nothing to tap, so no pills. The member row speaks it. */
export default function MemberDayChips({ userId, days, role }: MemberDayChipsProps) {
  const styles = useStyles();
  const index = useCrewDaysIndex();
  const line = memberDaysLine(index, userId, days);
  const text = [role, line].filter(Boolean).join(' · ');
  if (!text) return null;
  return (
    <Text style={styles.text} maxFontSizeMultiplier={MAX_FONT_SCALE}>
      {text}
    </Text>
  );
}

const useStyles = makeStyles((t) => ({
  text: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
}));

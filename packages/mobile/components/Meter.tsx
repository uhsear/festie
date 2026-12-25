import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';

interface MeterProps {
  /** 0 to 100. */
  value: number;
  /** The word or name on the line above the bar. The bar itself is not read aloud, so the words must tell the value. */
  label?: ReactNode;
  /** The number at the end of that line. */
  number?: string;
  /** The bold number leads. */
  lead?: boolean;
  /** aqua: your own choice or progress. neutral: a count to compare. */
  tone?: 'aqua' | 'neutral';
  style?: StyleProp<ViewStyle>;
}

/** Bar of 8 with pill ends, with its word and its number on one line above. Twin of the web ui/Meter. */
export default function Meter({ value, label, number, lead = false, tone = 'aqua', style }: MeterProps) {
  const t = useTokens();
  const styles = useStyles();
  const width = `${Math.min(100, Math.max(0, value))}%` as const;
  return (
    <View style={style}>
      {label !== undefined || number !== undefined ? (
        <View style={styles.line}>
          <Text style={styles.label}>{label}</Text>
          {number !== undefined ? <Text style={[styles.number, lead && styles.numberLead]}>{number}</Text> : null}
        </View>
      ) : null}
      <View style={styles.track}>
        <View style={[styles.fill, { width, backgroundColor: tone === 'neutral' ? t.colors.control.meter : t.colors.accent.aqua }]} />
      </View>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  line: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: t.spacing[3],
    marginBottom: 6,
  },
  label: {
    ...typeStyle('label', 400, { brandFace: true }),
    flex: 1,
    color: t.colors.text.primary,
  },
  number: {
    ...typeStyle('label', 400, { brandFace: true, tabular: true }),
    color: t.colors.text.primary,
  },
  numberLead: typeStyle('label', 700, { brandFace: true, tabular: true }),
  track: {
    height: 8,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.overlay[5],
    overflow: 'hidden',
  },
  fill: {
    height: 8,
    borderRadius: t.radii.pill,
  },
}));

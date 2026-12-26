import type { ReactNode } from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import type { StyleProp, TextStyle } from 'react-native';
import type { StatusWordKind } from '@festie/shared/utils/facts';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import Sign from './Sign';

interface StatusWordProps {
  kind: StatusWordKind;
  children: ReactNode;
  style?: StyleProp<TextStyle>;
  /** The text cap of what stands beside it, so both grow alike. */
  maxScale?: number;
}

/** The shape says the state too, so the colour is never alone. Nothing here moves. */
function StatusSign({ kind }: { kind: StatusWordKind }) {
  const t = useTokens();
  const styles = useStyles();
  switch (kind) {
    case 'live':
      return <View style={[styles.dot, styles.liveDot]} />;
    case 'waiting':
      return <View style={[styles.dot, styles.waitingDot]} />;
    case 'draft':
      return <View style={styles.draftRing} />;
    case 'done':
      return <Sign name="check" size={t.iconSize.sm} color={t.colors.accent.aqua} />;
    case 'failed':
      return <Sign name="circle-alert" size={t.iconSize.sm} color={t.colors.text.danger} />;
    default:
      return null;
  }
}

/** The state of a set, a row or a draft in one word or line: no ground and no line. */
export default function StatusWord({ kind, children, style, maxScale }: StatusWordProps) {
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
  const plain = kind === 'soon' || kind === 'later' || kind === 'over';
  return (
    <View style={styles.row}>
      {plain ? null : (
        <View style={[styles.sign, { height: (styles.text.lineHeight ?? 18) * Math.min(fontScale, maxScale ?? fontScale) }]}>
          <StatusSign kind={kind} />
        </View>
      )}
      <Text
        maxFontSizeMultiplier={maxScale}
        style={[
          styles.text,
          kind === 'live' && styles.liveInk,
          kind === 'soon' && styles.soonInk,
          kind === 'over' && styles.over,
          kind === 'failed' && styles.failedInk,
          style,
        ]}
      >
        {children}
      </Text>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: 'row',
    flexShrink: 1,
    gap: 6,
  },
  sign: {
    justifyContent: 'center',
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: t.radii.pill,
  },
  liveDot: {
    backgroundColor: t.colors.live.fill,
  },
  waitingDot: {
    borderWidth: 2,
    borderColor: t.colors.accent.amber,
  },
  draftRing: {
    width: 16,
    height: 16,
    borderRadius: t.radii.pill,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: t.colors.text.secondary,
  },
  text: {
    ...typeStyle('label', 600, { brandFace: true }),
    flexShrink: 1,
    color: t.colors.text.primary,
  },
  liveInk: { color: t.colors.live.text },
  soonInk: { color: t.colors.accent.amber },
  over: {
    ...typeStyle('label', 500, { brandFace: true }),
    color: t.colors.text.secondary,
  },
  failedInk: { color: t.colors.text.danger },
}));

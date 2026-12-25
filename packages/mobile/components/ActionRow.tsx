import { useCallback, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Text, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, FadeOut, SlideInDown, SlideOutDown } from 'react-native-reanimated';
import { initialWindowMetrics, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { durationEffects, durationSpatial, elevation, spacing } from '@festie/shared/tokens';
import { useAnnounce, useAnnounceIos } from '../hooks/useAnnounce';
import { useTabBarInset } from '../hooks/useListBottomInset';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { makeStyles, MAX_FONT_SCALE, typeStyle } from '../hooks/useTokens';
import Button, { type ButtonProps } from './Button';

/** One button of a last row. The row sets its kind and width. */
export interface Act extends Omit<ButtonProps, 'variant' | 'size' | 'style'> {
  /** Shown under 360pt and at large text ("Save 2" for "Save 2 changes"). The full label is still spoken. */
  short?: string;
}

/** Under this width a label uses its short form. */
const NARROW_W = 360;
/** Under this height the second button stands above the main one. */
const LOW_H = 680;
/** From this width on the bar stands at the edge over the full width. */
const WIDE_W = 1024;
/** The round SOS button and its margins. */
const SOS_ROOM = { width: 76, height: 64 };
/** The narrowest half of a question at the normal text size. */
const HALF_MIN = 124;

function ActButton({ act, ...look }: { act: Act } & Pick<ButtonProps, 'variant' | 'style'>) {
  const { width, fontScale } = useWindowDimensions();
  const { short, label, ...button } = act;
  const narrow = width < NARROW_W || fontScale >= MAX_FONT_SCALE;
  return <Button accessibilityLabel={label} {...button} {...look} label={(narrow && short) || label} />;
}

interface ActsProps {
  /** The one filled button. */
  main: Act;
  second?: Act;
  quiet?: Act;
  /** Keeps the place of the round SOS button free at the right, on a screen that shows it there. */
  sosRoom?: boolean;
}

interface BarProps {
  /**
   * Docks the row at the foot of the screen, over the content. `float` stands 8 above the tab bar with round corners.
   * `edge` is for a screen without a tab bar: full width, square, over the safe area. Pad the content by `useBarRoom()`.
   */
  bar?: 'float' | 'edge';
  /** Spoken when it changes ("2 unsaved changes"), and shown at the left on a wide window. Put the count in `main` too. */
  note?: string;
  /** Why the last act failed, or what stops it. It stays until the caller takes it away. */
  failed?: { title: string; detail?: string };
  /** The bar of a selection: how many are chosen, and a button that clears them. */
  selected?: number;
  onClear?: () => void;
}

/**
 * The last row of an offer: main first, then second, then quiet. The main button is the widest and never leaves the
 * bottom line: what does not fit, and the second one in a low window, goes to a line above it.
 */
export default function ActionRow({ main, second, quiet, sosRoom, bar, ...words }: ActsProps & BarProps) {
  const styles = useStyles();
  const { height } = useWindowDimensions();
  const row = (
    <View style={[styles.row, sosRoom && styles.sosRoom]}>
      <ActButton act={main} variant="primary" style={styles.main} />
      {second ? <ActButton act={second} variant="secondary" style={height < LOW_H ? styles.ownLine : styles.other} /> : null}
      {quiet ? <ActButton act={quiet} variant="ghost" style={styles.other} /> : null}
    </View>
  );
  return bar ? <Bar at={bar} {...words}>{row}</Bar> : row;
}

/**
 * The last row of a question: Cancel left, the act right, equal halves. When a half gets too narrow they stack with
 * the act on top.
 */
export function YesNo({ no, yes, danger = false }: { no: Act; yes: Act; danger?: boolean }) {
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
  const half = [styles.half, { minWidth: HALF_MIN * fontScale }];
  return (
    <View style={styles.row}>
      <ActButton act={no} variant="ghost" style={half} />
      <ActButton act={yes} variant={danger ? 'danger' : 'primary'} style={half} />
    </View>
  );
}

// The height of the docked bar on the screen in view, so a toast and the end of a list stand clear of it.
let barRoom = 0;
const listeners = new Set<() => void>();
function setBarRoom(next: number) {
  barRoom = next;
  listeners.forEach((l) => l());
}

/** The space a docked bar takes above the tab bar or the edge, with its gap. 0 without a bar. */
export function useBarRoom(): number {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => barRoom,
  );
}

function Bar({ at, note, failed, selected, onClear, children }: Omit<BarProps, 'bar'> & { at: 'float' | 'edge'; children: ReactNode }) {
  const styles = useStyles();
  const reduceMotion = useReduceMotion();
  const tabBar = useTabBarInset();
  const insets = useSafeAreaInsets();
  const wide = useWindowDimensions().width >= WIDE_W;
  const edge = at === 'edge';
  const [height, setHeight] = useState(0);
  const chosen = selected === undefined ? undefined : `${selected.toLocaleString('en-US')} selected`;
  useAnnounce(failed ? [failed.title, failed.detail].filter(Boolean).join('. ') : note);
  useAnnounceIos(chosen);
  useFocusEffect(
    useCallback(() => {
      if (!height) return;
      setBarRoom(height + (edge ? 0 : spacing[2]));
      return () => setBarRoom(0);
    }, [height, edge]),
  );
  const place = edge
    ? [styles.edge, { paddingBottom: Math.max(spacing[3], insets.bottom || (initialWindowMetrics?.insets.bottom ?? 0)) }]
    : [styles.float, { bottom: tabBar + (wide ? 0 : spacing[2]) }, wide && styles.wideFloat];
  return (
    <Animated.View
      entering={reduceMotion ? FadeIn.duration(durationEffects.fast) : SlideInDown.duration(durationSpatial.med)}
      exiting={reduceMotion ? FadeOut.duration(durationEffects.fast) : SlideOutDown.duration(durationEffects.med)}
      onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
      style={[styles.bar, place, wide && styles.wide]}
    >
      {chosen !== undefined ? (
        <View style={styles.selection}>
          <Text style={styles.strong} accessibilityLiveRegion="polite">
            {chosen}
          </Text>
          <Button label="Clear" accessibilityLabel="Clear selection" variant="ghost" size="sm" icon="close" onPress={onClear} />
        </View>
      ) : null}
      {failed ? (
        <View style={styles.words}>
          <Text style={styles.failed}>{failed.title}</Text>
          {failed.detail ? <Text style={styles.note}>{failed.detail}</Text> : null}
        </View>
      ) : null}
      {note && !failed && wide ? <Text style={[styles.words, styles.note]}>{note}</Text> : null}
      {children}
    </Animated.View>
  );
}

const useStyles = makeStyles((t) => ({
  // Reversed, so the first button keeps the bottom line and the ones that do not fit go above it.
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap-reverse',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  sosRoom: {
    minHeight: SOS_ROOM.height,
    paddingRight: SOS_ROOM.width,
  },
  main: {
    flexGrow: 4,
    flexShrink: 1,
  },
  other: {
    flexGrow: 1,
    flexShrink: 1,
  },
  ownLine: {
    flexBasis: '100%',
  },
  // Two bases and the gap stay under the full width, so both fit on one line and grow to equal halves.
  half: {
    flexBasis: '45%',
    flexGrow: 1,
    maxWidth: '100%',
  },
  bar: {
    position: 'absolute',
    gap: t.spacing[2],
    borderColor: t.colors.border.edge,
    backgroundColor: t.colors.bg.card,
  },
  float: {
    left: t.spacing[2],
    right: t.spacing[2],
    padding: t.spacing[2],
    borderWidth: 1,
    borderRadius: t.radii.lg,
    ...elevation.low,
  },
  edge: {
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: t.spacing[3],
    paddingHorizontal: t.spacing[4],
    borderTopWidth: 1,
  },
  wide: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: t.spacing[4],
  },
  wideFloat: {
    left: 0,
    right: 0,
    borderWidth: 0,
    borderTopWidth: 1,
    borderRadius: 0,
  },
  selection: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.spacing[2],
    paddingLeft: t.spacing[3],
  },
  words: {
    flexShrink: 1,
    gap: t.spacing[1],
    paddingHorizontal: t.spacing[3],
    paddingTop: t.spacing[2],
  },
  strong: {
    ...typeStyle('body', 600, { tabular: true }),
    flexShrink: 1,
    color: t.colors.text.primary,
  },
  failed: {
    ...typeStyle('body', 600),
    color: t.colors.text.danger,
  },
  note: {
    ...typeStyle('body'),
    color: t.colors.text.secondary,
  },
}));

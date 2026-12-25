import { useEffect, type ReactNode } from 'react';
import { Platform, Text, View, useWindowDimensions } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { useRouter, type Href } from 'expo-router';
import { duration, easing } from '@festie/shared/tokens';
import { PENDING_ROW_LABEL } from '@festie/shared/utils';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { useReduceMotion } from '../hooks/useReduceMotion';
import AppPressable from './AppPressable';
import Sign from './Sign';
import { StageRail } from './StageName';
import StatusWord from './StatusWord';

interface RowProps {
  /** What stands first: a StageRail, a face, a SignDisc or a sign of 20. */
  lead?: ReactNode;
  name: ReactNode;
  /** The second line: words, or facts as elements. */
  second?: ReactNode;
  /** A fact at the end of the row, part of the tap area. */
  end?: ReactNode;
  /** A second target: a button beside the words. It drops under them, at the right, when they get too narrow. */
  action?: ReactNode;
  /** `to` opens a page; `onPress` does something else. Without both the row is plain. */
  to?: Href;
  onPress?: () => void;
  /** The arrow for an `onPress` that opens a page, or the sign of a link that leaves the app. */
  opens?: 'page' | 'web';
  tone?: 'danger';
  /** The current one of a list: a check at the end. */
  chosen?: boolean;
  /** Select form: a check box first and a tint over the whole row. */
  selected?: boolean;
  /** The row opens its details below itself: the arrow turns down. */
  expanded?: boolean;
  /** Not sent yet: a dashed line and the words. */
  waiting?: boolean;
  /** This person needs help: a red rail. Say it in `second` too. */
  help?: boolean;
  /** On a page with the SOS button, nothing stands under it. */
  sosSpace?: boolean;
  disabled?: boolean;
  /** Hairline above the row: every row of a list but the first. */
  divider?: boolean;
  /** The row brings the side space of its card, so a pressed or selected ground reaches the edges. */
  inCard?: boolean;
  /** Spoken in place of the words of the row, when a sign or an arrow on it says something too. */
  label?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

/** The words keep this much, times the text scale. Less than that puts the button under them. */
const MIN_WORDS = 130;
/** SOS (64), and 12 beside it. */
const SOS_SPACE = 76;
const FACE = 40;

/** A sign on a quiet disc, for a row about a thing in place of a person. */
export function SignDisc({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return <View style={styles.signDisc}>{children}</View>;
}

function CheckBox({ on }: { on: boolean }) {
  const t = useTokens();
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24" strokeLinecap="round" strokeLinejoin="round">
      <Path
        d="M8 .5h8A7.5 7.5 0 0 1 23.5 8v8a7.5 7.5 0 0 1-7.5 7.5H8A7.5 7.5 0 0 1 .5 16V8A7.5 7.5 0 0 1 8 .5Z"
        fill={on ? t.colors.accent.aqua : 'none'}
        stroke={on ? t.colors.accent.aqua : t.colors.border.input}
      />
      {on ? <Path d="m17.3 8-7.3 7.3L6.7 12" fill="none" stroke={t.colors.text.onLightAccent} strokeWidth={1.75} /> : null}
    </Svg>
  );
}

function Arrow({ expanded }: { expanded?: boolean }) {
  const t = useTokens();
  const reduceMotion = useReduceMotion();
  const turn = useSharedValue(expanded ? 1 : 0);
  useEffect(() => {
    const to = expanded ? 1 : 0;
    turn.value = reduceMotion ? to : withTiming(to, { duration: duration.fast, easing: Easing.bezier(...easing.out.bezier) });
  }, [expanded, reduceMotion, turn]);
  const turned = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value * 90}deg` }] }));
  return (
    <Animated.View style={turned}>
      <Sign name="chevron-right" size={t.iconSize.md} color={t.colors.text.secondary} />
    </Animated.View>
  );
}

/** One line of a list: what it is, one or two facts, and at most one more target. */
export default function Row({
  lead,
  name,
  second,
  end,
  action,
  to,
  onPress,
  opens = to ? 'page' : undefined,
  tone,
  chosen = false,
  selected,
  expanded,
  waiting = false,
  help = false,
  sosSpace = false,
  disabled = false,
  divider = false,
  inCard = false,
  label,
  testID,
  style,
}: RowProps) {
  const t = useTokens();
  const styles = useStyles();
  const router = useRouter();
  const { fontScale, width } = useWindowDimensions();
  const words = Math.min(MIN_WORDS * fontScale, width / 2);
  const danger = tone === 'danger' && styles.danger;
  const press = to ? () => router.push(to) : onPress;
  const target = [
    styles.target,
    inCard && styles.inCard,
    waiting && styles.waitingSpace,
    // A row cannot measure its lead before it lays out, so it counts a face.
    action ? { minWidth: words + (lead ? FACE + t.spacing[3] : 0) } : null,
  ];

  const body = (
    <>
      {help ? <StageRail color={t.colors.accent.coralStrong} /> : null}
      {selected === undefined ? null : <CheckBox on={selected} />}
      {lead ? (
        <View style={styles.lead} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {lead}
        </View>
      ) : null}
      {/* The end drops under the words when they get too narrow. */}
      <View style={styles.wordsAndEnd}>
        <View style={[styles.words, end ? { flexBasis: words } : null]}>
          {typeof name === 'string' ? <Text style={[styles.name, danger]}>{name}</Text> : name}
          {typeof second === 'string' ? <Text style={styles.second}>{second}</Text> : second}
          {waiting ? <StatusWord kind="waiting">{PENDING_ROW_LABEL}</StatusWord> : null}
        </View>
        {end ? <View style={styles.end}>{typeof end === 'string' ? <Text style={styles.second}>{end}</Text> : end}</View> : null}
      </View>
      {chosen ? <Sign name="check" size={t.iconSize.md} color={t.colors.accent.aqua} /> : null}
      {opens === 'page' || expanded !== undefined ? <Arrow expanded={expanded} /> : null}
      {opens === 'web' ? <Sign name="external-link" size={t.iconSize.md} color={t.colors.text.secondary} /> : null}
    </>
  );

  return (
    <View
      style={[
        styles.row,
        divider && styles.divider,
        selected && styles.selected,
        waiting && styles.waiting,
        sosSpace && styles.sosSpace,
        disabled && styles.off,
        style,
      ]}
    >
      {press ? (
        <AppPressable
          style={target}
          onPress={press}
          disabled={disabled}
          accessibilityRole={selected !== undefined ? 'checkbox' : opens === 'web' ? 'link' : 'button'}
          accessibilityLabel={label}
          accessibilityState={{ disabled, selected: chosen, checked: selected, expanded }}
          testID={testID}
          // A row changes its ground. Android has its ripple for that.
          activeOpacity={1}
        >
          {({ pressed }) => (
            <>
              {pressed && Platform.OS !== 'android' ? <View style={styles.pressed} /> : null}
              {body}
            </>
          )}
        </AppPressable>
      ) : (
        <View style={target} testID={testID}>
          {body}
        </View>
      )}
      {action ? <View style={[styles.action, inCard && styles.inCardEnd]}>{action}</View> : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  divider: {
    borderTopWidth: 1,
    borderTopColor: t.colors.border.default,
  },
  selected: {
    backgroundColor: t.colors.bg.chosen,
  },
  waiting: {
    marginVertical: t.spacing[1],
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: t.colors.text.secondary,
    borderRadius: t.radii.default,
    overflow: 'hidden',
  },
  sosSpace: {
    paddingRight: SOS_SPACE,
  },
  off: {
    opacity: 0.5,
  },
  target: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    minHeight: 56,
    paddingVertical: t.spacing[2],
  },
  pressed: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: t.colors.overlay[4],
  },
  inCard: {
    paddingHorizontal: t.spacing[4],
  },
  waitingSpace: {
    paddingHorizontal: t.spacing[3],
  },
  // A row of its own, so a StageRail stretches to the height and a face stands in the middle.
  lead: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
  },
  words: {
    flex: 1,
    gap: 2,
  },
  name: {
    ...typeStyle('body', 600),
    lineHeight: Math.round(t.fontSize[16] * 1.3),
    color: t.colors.text.primary,
  },
  danger: {
    color: t.colors.text.danger,
  },
  second: {
    ...typeStyle('label', 400, { brandFace: true }),
    color: t.colors.text.secondary,
  },
  wordsAndEnd: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: t.spacing[3],
    rowGap: 2,
  },
  end: {
    maxWidth: '100%',
  },
  action: {
    maxWidth: '100%',
    marginLeft: 'auto',
    paddingLeft: t.spacing[3],
    paddingVertical: 6,
  },
  inCardEnd: {
    paddingRight: t.spacing[4],
  },
  signDisc: {
    width: FACE,
    height: FACE,
    borderRadius: t.radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: t.colors.overlay[5],
  },
}));

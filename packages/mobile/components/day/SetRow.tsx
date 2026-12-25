import type { ReactNode } from 'react';
import { StyleSheet, Text, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import { SET_SHEET_COPY } from '@festie/shared/constants/setSheetCopy';
import { clashLine, rowLabel, type RowClash, type RowPick, type RowTime, type RowWords } from '@festie/shared/utils/dayRows';
import { resolveStageColor } from '@festie/shared/utils/stageColor';
import { MAX_FONT_SCALE, makeStyles, typeStyle, useTokens } from '../../hooks/useTokens';
import { RowOpenButton, type artistOpenActions } from '../ArtistName';
import Button from '../Button';
import { ClashSwatch } from '../ClashHatch';
import LiveText from '../LiveText';
import PickMark, { closeOpenPick, PickSign } from './PickMark';

export interface SetRowProps {
  /** setRowWords() or timeRowWords(). */
  words: RowWords;
  stageColor?: string | null;
  /** Opens the set from the whole row. Without it the row is plain text to read. */
  onOpen?: () => void;
  /** artistOpenActions(): each artist of the set as an action of a screen reader. */
  actions?: ReturnType<typeof artistOpenActions>;
  /** The pick at the end. If `end` is there too, the sign stands after the name. */
  pick?: RowPick;
  clash?: RowClash | null;
  /** Another end: a quiet button, a tick box, "15 min left". */
  end?: ReactNode;
  /** Extra lines under the words, as Text. */
  children?: ReactNode;
  /** The same lines for the label of the row, because the row is one stop for a screen reader. */
  childrenSpoken?: string;
  /** The first row of a list has no line above it. */
  first?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** A time row on a phone of 320 has 200 for its words and the sign, so the words never ask for more than this. */
const WORDS_MAX_MIN = 160;

/** The one row of a set in a list that is not a time list. `time` and `strong` belong to TimeRow. */
export default function SetRow({
  words,
  stageColor,
  onOpen,
  actions,
  pick,
  clash,
  end,
  children,
  childrenSpoken,
  first = false,
  style,
  time,
  strong = false,
}: SetRowProps & { time?: RowTime; strong?: boolean }) {
  const t = useTokens();
  const s = useStyles();
  const { fontScale } = useWindowDimensions();
  const { name, line, spoken } = words;
  const label = rowLabel({ spoken, pick: pick?.current, clash, childrenSpoken });
  const hasEnd = end !== undefined;
  const failed = pick?.onPick && pick.sync === 'failed';
  return (
    <View style={[s.row, style]} onTouchStart={closeOpenPick}>
      {onOpen ? <RowOpenButton style={StyleSheet.absoluteFill} onPress={onOpen} accessibilityLabel={label} {...actions} /> : null}
      {time ? (
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[s.time, { minWidth: 44 * Math.min(fontScale, MAX_FONT_SCALE) }]}
        >
          <Text style={s.clock} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {time.time}
          </Text>
          {time.period ? (
            <Text style={s.period} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {time.period}
            </Text>
          ) : null}
        </View>
      ) : null}
      {/* The end goes under the words by itself where the words would get less than 128 at the text size. */}
      <View style={[s.body, !first && s.line]} pointerEvents="box-none">
        <View style={[s.rail, { backgroundColor: resolveStageColor(stageColor, t.colors.text.muted) }]} pointerEvents="none" />
        <View
          pointerEvents="none"
          style={[s.words, { minWidth: Math.min(128 * fontScale, WORDS_MAX_MIN) }]}
          // The button of the row says all of this. Without one the words are a stop of their own.
          {...(onOpen
            ? { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const }
            : { accessible: true, accessibilityRole: 'text' as const, accessibilityLabel: label })}
        >
          <View style={s.nameLine}>
            <Text style={[s.name, strong && s.strong]} numberOfLines={3}>
              {name}
            </Text>
            {hasEnd && pick?.current ? <PickSign priority={pick.current} /> : null}
          </View>
          {line ? <Text style={s.quiet}>{line}</Text> : null}
          {clash ? (
            <View style={s.clash}>
              <View style={s.clashSign}>
                <ClashSwatch color={t.colors.clash.mark} size={t.iconSize.sm} />
              </View>
              <Text style={s.clashText}>{clashLine(clash)}</Text>
            </View>
          ) : null}
          {children ? <View style={s.extra}>{children}</View> : null}
        </View>
        {hasEnd ? end : pick ? <PickMark name={name} {...pick} /> : null}
        {failed ? (
          <View style={s.failed} pointerEvents="box-none">
            <LiveText style={s.failedText}>{SET_SHEET_COPY.status.pickNotSaved}</LiveText>
            {pick.onRetry ? <Button variant="quiet" label={SET_SHEET_COPY.status.retry} onPress={pick.onRetry} /> : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: 'row',
    gap: t.spacing[2],
  },
  time: {
    paddingVertical: 10,
  },
  clock: {
    ...typeStyle('label', 600, { brandFace: true, tabular: true }),
    // The line height of the name, so the two stand on one line.
    lineHeight: typeStyle('body').lineHeight,
    color: t.colors.text.primary,
  },
  period: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  body: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    alignContent: 'center',
    minHeight: 56,
    paddingVertical: 10,
    paddingLeft: t.spacing[4],
    columnGap: t.spacing[3],
    rowGap: t.spacing[1],
  },
  line: {
    borderTopWidth: 1,
    borderTopColor: t.colors.border.edge,
  },
  rail: {
    position: 'absolute',
    left: 0,
    top: 10,
    bottom: 10,
    width: 4,
    borderRadius: t.radii.pill,
  },
  words: {
    flex: 1,
  },
  nameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  name: {
    ...typeStyle('body', 600),
    color: t.colors.text.primary,
    flexShrink: 1,
  },
  strong: typeStyle('body', 700),
  quiet: {
    ...typeStyle('label', 400, { brandFace: true }),
    color: t.colors.text.secondary,
  },
  clash: {
    flexDirection: 'row',
    gap: t.spacing[2],
    marginTop: t.spacing[1],
  },
  clashSign: {
    height: typeStyle('label').lineHeight,
    justifyContent: 'center',
  },
  clashText: {
    ...typeStyle('label', 500, { brandFace: true }),
    color: t.colors.text.primary,
    flexShrink: 1,
  },
  extra: {
    marginTop: t.spacing[1],
  },
  failed: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: t.spacing[3],
    rowGap: t.spacing[1],
  },
  failedText: {
    ...typeStyle('label', 600, { brandFace: true }),
    color: t.colors.text.danger,
  },
}));

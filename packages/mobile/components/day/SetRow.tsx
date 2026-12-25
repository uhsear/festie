import type { ReactElement, ReactNode } from 'react';
import { StyleSheet, Text, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import { SET_SHEET_COPY } from '@festie/shared/constants/setSheetCopy';
import { clashLine, rowLabel, type RowClash, type RowPick, type RowTime, type RowWords } from '@festie/shared/utils/dayRows';
import { MAX_FONT_SCALE, makeStyles, typeStyle } from '../../hooks/useTokens';
import { RowOpenButton, type artistOpenActions } from '../ArtistName';
import Button from '../Button';
import ClashNote from '../ClashNote';
import LiveText from '../LiveText';
import { StageRail } from '../StageName';
import PickMark, { closeOpenPick, pickJustOpened, PickSign, rowsJustMoved } from './PickMark';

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
  /**
   * Another end: a quiet button, a tick box, "15 min left". Null: nothing stands at the end, and the sign is after the name.
   * Words are a string: a finger on them opens the row. A sign that is only to read needs pointerEvents="none" for that.
   */
  end?: string | ReactElement | null;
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
  const s = useStyles();
  const { fontScale } = useWindowDimensions();
  const { name, line, spoken } = words;
  const label = rowLabel({ spoken, pick: pick?.current, clash, childrenSpoken });
  const hasEnd = end !== undefined;
  const failed = pick?.onPick && pick.sync === 'failed';
  return (
    // On release, not when the finger lands: the rows must not move under a press. A scroll ends without a release.
    <View style={[s.row, style]} onTouchEnd={closeOpenPick} onStartShouldSetResponderCapture={rowsJustMoved}>
      {onOpen ? (
        <RowOpenButton
          style={StyleSheet.absoluteFill}
          onPress={() => {
            if (!pickJustOpened()) onOpen();
          }}
          accessibilityLabel={label}
          {...actions}
        />
      ) : null}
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
        <StageRail color={stageColor} style={s.rail} />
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
            <View style={s.extra}>
              <ClashNote>{clashLine(clash)}</ClashNote>
            </View>
          ) : null}
          {children ? <View style={s.extra}>{children}</View> : null}
        </View>
        {typeof end === 'string' ? (
          <View style={s.end} pointerEvents="none">
            <Text style={s.endWords}>{end}</Text>
          </View>
        ) : end ? (
          <View style={s.end} pointerEvents="box-none">
            {end}
          </View>
        ) : pick && !hasEnd ? (
          <PickMark name={name} {...pick} />
        ) : null}
        {failed ? (
          <View style={s.failed} pointerEvents="box-none">
            <View pointerEvents="none">
              <LiveText style={s.failedText}>{SET_SHEET_COPY.status.pickNotSaved}</LiveText>
            </View>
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
    // A finger on the rail opens the row.
    pointerEvents: 'none',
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
  extra: {
    marginTop: t.spacing[1],
  },
  // At the edge like the pick sign, also when it goes under the words.
  end: {
    marginLeft: 'auto',
  },
  endWords: {
    ...typeStyle('label', 600, { brandFace: true }),
    color: t.colors.text.primary,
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

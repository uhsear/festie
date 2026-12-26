import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, BackHandler, findNodeHandle, Text, View, type ViewInstance } from 'react-native';
import Animated, { FadeInLeft } from 'react-native-reanimated';
import { PRIORITY_SYMBOLS } from '@festie/shared/constants/config';
import { duration } from '@festie/shared/tokens';
import type { Priority } from '@festie/shared/types';
import { pickMarkLabel, type RowPick } from '@festie/shared/utils/dayRows';
import { useHaptics } from '../../hooks/useHaptics';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { useRepeatPress } from '../../hooks/usePickPop';
import { MAX_FONT_SCALE, makeStyles, typeStyle, useTokens } from '../../hooks/useTokens';
import { priorityColor } from '../../lib/priorityColor';
import { PRIORITY_BUTTONS } from '../../lib/prioritySymbol';
import Button from '../Button';
import IconButton from '../IconButton';
import PriorityIcon from '../PriorityIcon';
import Sign from '../Sign';

/**
 * The pills open where the sign was. A tap this soon after was aimed at the sign (a double tap), so it picks, opens and
 * closes nothing. Longer than on the web, because a press counts here when the finger leaves.
 */
const REVEAL_READ_MS = 400;

let closeOpen: (() => void) | null = null;
let openedAt = -Infinity;
let closedAt = -Infinity;

/** True for the second half of a double tap on a sign. Below the words the pills leave their place to the row, so the row asks too. */
export const pickJustOpened = (): boolean => performance.now() - openedAt < REVEAL_READ_MS;

/**
 * True for a finger that lands this soon after the pills opened, or after a finger closed them: the rows moved, and it was
 * aimed at what stood there before. The row then takes the touch from all that is in it. A key and TalkBack press without a touch.
 * shortcut: only the rows ask, so a double tap in the last row can press what follows the list. A screen with a control
 * there gives this to the view around both, as onStartShouldSetResponderCapture.
 */
export const rowsJustMoved = (): boolean => pickJustOpened() || performance.now() - closedAt < REVEAL_READ_MS;

/**
 * VoiceOver presses with a touch of its own, always on what it has just read, so with a screen reader no touch is ignored.
 * If the phone cannot tell, there may be one.
 */
const allowScreenReader = async (): Promise<void> => {
  const on = await AccessibilityInfo.isScreenReaderEnabled().catch(() => true);
  if (on) openedAt = closedAt = -Infinity;
};

/** Starts that time. Also for a screen that puts a new question where the pressed button stood. */
export const movedByFinger = (): void => {
  closedAt = performance.now();
  void allowScreenReader();
};

/** Closes the open choice, if there is one. The rows call it when a finger leaves; a list calls it for the ground between them. */
export const closeOpenPick = (): void => {
  if (!closeOpen || pickJustOpened()) return;
  closeOpen();
  movedByFinger();
};

/** The sign of a pick, to read. With `word` it says Must, Want or Maybe beside it. The label of the row speaks it. */
export function PickSign({ priority, word = false }: { priority: Priority; word?: boolean }) {
  const t = useTokens();
  const s = useStyles();
  return (
    <View style={s.sign} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <PriorityIcon priority={priority} size={t.iconSize.sm} color={priorityColor(t, priority)} filled />
      {word ? <Text style={s.signWord}>{PRIORITY_SYMBOLS[priority].short}</Text> : null}
    </View>
  );
}

/**
 * The pick at the end of a row, as a sign alone. A tap opens Must, Want and Maybe in the same place, the next tap picks
 * and closes. A tap on another row and the Back button close it. Without `onPick` it is only the sign, to read.
 */
export default function PickMark({ name, current, onPick, sync, word = true }: RowPick & { name: string }) {
  const t = useTokens();
  const s = useStyles();
  const haptics = useHaptics();
  const reduceMotion = useReduceMotion();
  const isRepeat = useRepeatPress();
  const [open, setOpen] = useState(false);
  const focusRef = useRef<ViewInstance>(null);
  const moveFocus = useRef(false);

  // The control that was tapped is gone, so the focus of a screen reader goes to the one in its place.
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    const node = findNodeHandle(focusRef.current);
    if (node) AccessibilityInfo.setAccessibilityFocus(node);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    closeOpen?.();
    closeOpen = close;
    openedAt = performance.now();
    void allowScreenReader();
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      moveFocus.current = true;
      close();
      return true;
    });
    return () => {
      if (closeOpen === close) closeOpen = null;
      back.remove();
    };
  }, [open]);

  if (!onPick) return current ? <PickSign priority={current} word={word} /> : null;

  if (open) {
    return (
      <Animated.View
        // Its own touch must not reach the row, which would close it.
        onTouchEnd={(e) => e.stopPropagation()}
        onAccessibilityEscape={() => {
          moveFocus.current = true;
          setOpen(false);
        }}
        entering={reduceMotion ? undefined : FadeInLeft.duration(duration.fast).withInitialValues({ transform: [{ translateX: -t.spacing[2] }] })}
        style={s.pills}
      >
        {PRIORITY_BUTTONS.map(({ value, label, short }) => {
          const chosen = current === value;
          return (
            <Button
              key={value}
              ref={chosen || (!current && value === 'must') ? focusRef : undefined}
              variant="secondary"
              label={short}
              accessibilityLabel={`${label}: ${name}`}
              accessibilityState={{ selected: chosen }}
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              icon={(size) => (
                <PriorityIcon priority={value} size={size} color={chosen ? priorityColor(t, value) : t.colors.text.secondary} filled={chosen} />
              )}
              style={[s.pill, { borderColor: chosen ? priorityColor(t, value) : t.colors.border.edge }]}
              onPress={() => {
                if (pickJustOpened() || isRepeat(value)) return;
                haptics.select();
                moveFocus.current = true;
                setOpen(false);
                movedByFinger();
                onPick(chosen ? null : value);
              }}
            />
          );
        })}
      </Animated.View>
    );
  }

  return (
    <View style={s.mark}>
      <IconButton
        ref={focusRef}
        label={pickMarkLabel(name, { current, sync })}
        accessibilityState={{ expanded: false }}
        sign={(size) => <PriorityIcon priority={current ?? 'must'} size={size} color={current ? priorityColor(t, current) : t.colors.text.secondary} filled={!!current} />}
        onPress={() => {
          if (current && isRepeat(current)) return;
          haptics.select();
          moveFocus.current = true;
          setOpen(true);
        }}
      />
      {sync === 'failed' ? (
        <View style={s.failed} pointerEvents="none">
          <Sign name="circle-alert" size={t.iconSize.sm} color={t.colors.text.danger} />
        </View>
      ) : null}
      {/* A save that ends at once shows nothing, so only a pick that waits for signal gets the dot. */}
      {sync === 'queued' ? <View style={s.waiting} pointerEvents="none" /> : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  sign: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  signWord: {
    ...typeStyle('label', 600, { brandFace: true }),
    color: t.colors.text.primary,
  },
  // The sign stands on the edge of the page, and its touch area reaches past it.
  mark: {
    marginLeft: 'auto',
    marginRight: -t.spacing[3],
  },
  waiting: {
    position: 'absolute',
    top: 6,
    right: t.spacing[1],
    width: 10,
    height: 10,
    borderRadius: t.radii.pill,
    borderWidth: 2,
    borderColor: t.colors.accent.amber,
  },
  failed: {
    position: 'absolute',
    top: t.spacing[1],
    right: 2,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.bg.primary,
  },
  pills: {
    width: 320,
    maxWidth: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[2],
  },
  pill: {
    flexGrow: 1,
    paddingLeft: t.spacing[2],
    paddingRight: t.spacing[2],
  },
}));

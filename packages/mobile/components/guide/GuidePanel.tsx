/**
 * GuidePanel.tsx: the words, the distance and the buttons under the big arrow, in every state of the guide. Display
 * only: what is true comes in as `view`, a tap goes out as an action, and useGuide() decides, speaks and measures.
 */
import { useEffect, useEffectEvent, useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, Text, View, findNodeHandle, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FIND_FRIEND_COPY } from '@festie/shared/constants';
import { GUIDE_BUTTON, GUIDE_MESSAGE, goneMessage, type GuideMessage } from '@festie/shared/constants/guideCopy';
import { durationEffects, durationSpatial, easing } from '@festie/shared/tokens';
import type { GuideKind } from '@festie/shared/utils/guide';
import { guideWords, hereWords, isPerson, nearWords, NO_GO_LINE, spokenLine, type GuideFacts, type GuideWords, type Units } from '@festie/shared/utils/guideWords';
import { useAnnounceIos } from '../../hooks/useAnnounce';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { bigNumberType, makeStyles, typeStyle, useLargeText, useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import Button from '../Button';
import DisplayWords from '../DisplayWords';
import FestieIcon from '../FestieIcon';
import IconButton from '../IconButton';
import PressableScale from '../PressableScale';
import Sign from '../Sign';
import SosControl, { SOS_CLEARANCE, SOS_CONTROL_SIZE } from '../SosControl';

/** What the guide knows now. `go` has a direction or a dial, `near` the circle, and the rest is a message. */
export type GuidePanelView =
  | { state: 'go' | 'near'; facts: GuideFacts }
  /** `setLine` is setLine() for the set of a stage. */
  | { state: 'here'; facts: GuideFacts; setLine?: string | null }
  | { state: 'finding' | 'no-permission' | 'location-off'; kind: GuideKind; name: string }
  | { state: 'no-fix' | 'precise-off' }
  | { state: 'far'; distanceM: number; units: Units }
  | { state: 'no-spot'; name: string }
  /** `onlyPosition` as goneMessage() explains it. */
  | { state: 'gone'; kind: GuideKind; name: string; onlyPosition: boolean };

export type GuidePanelAction =
  | 'change'
  | 'end'
  | 'face'
  | 'face-it'
  | 'settings'
  | 'turn-on-location'
  | 'retry'
  | 'directions'
  | 'nudge'
  | 'call-911';

/** useNudge(): "Looking for you". */
export interface GuideNudge {
  status: 'idle' | 'sending' | 'sent' | 'error';
  message: string | null;
}

interface PanelButton {
  action: GuidePanelAction;
  label: string;
  look: 'main' | 'second' | 'quiet' | 'danger';
}

interface PanelNote {
  text: string;
  icon: 'footprints' | 'clock' | 'triangle-alert';
}

export interface PanelText {
  /** The word, the distance and the name. Null for a message. */
  go: GuideWords | null;
  title: string;
  body: string | null;
  notes: PanelNote[];
  buttons: PanelButton[];
  /** The one line that has it all, for the screen reader and for a tap on the words. */
  spoken: string;
}

interface PanelOptions {
  /** The map does not turn with Reduce Motion, so only a compass word is true on it. */
  northUp: boolean;
  /** Large text on a short screen: the plain walking time goes when there is trouble. */
  tight: boolean;
  /** False when nobody can get the push: then the button is not there. */
  canNudge: boolean;
}

const CHANGE: PanelButton = { action: 'change', label: GUIDE_BUTTON.change, look: 'second' };
const END: PanelButton = { action: 'end', label: GUIDE_BUTTON.end, look: 'quiet' };
const DONE: PanelButton = { action: 'end', label: GUIDE_BUTTON.done, look: 'quiet' };
const NUDGE: PanelButton = { action: 'nudge', label: GUIDE_BUTTON.lookingForYou, look: 'main' };
const CALL: PanelButton = { action: 'call-911', label: GUIDE_BUTTON.call911, look: 'danger' };

const note = (text: string | null | undefined, icon: PanelNote['icon']): PanelNote[] => (text ? [{ text, icon }] : []);

const noGoNote = ({ noGo }: GuideFacts): PanelNote[] => note(noGo ? NO_GO_LINE : null, 'triangle-alert');

const plain = (message: GuideMessage, buttons: PanelButton[], notes: PanelNote[] = []): PanelText => ({
  go: null,
  title: message.title,
  body: message.body,
  notes,
  buttons,
  spoken: [`${message.title}.`, message.body, ...notes.map((n) => `${n.text}.`)].join(' '),
});

const withMain = (message: GuideMessage, action: GuidePanelAction): PanelText =>
  plain(message, [{ action, label: message.button, look: 'main' }, END]);

function goText(facts: GuideFacts, { northUp, tight }: PanelOptions): PanelText {
  const all = guideWords(facts);
  const compass: GuideFacts = { ...facts, trust: 'none' };
  const words = northUp ? { ...all, word: guideWords(compass).word } : all;
  const { info, trouble } = words;
  const person = isPerson(facts.kind);
  const timed = person || !!facts.timing;
  const dropsInfo = tight && !!trouble && !timed;
  return {
    go: words,
    title: words.word,
    body: null,
    notes: [
      ...note(dropsInfo ? null : info?.text, info?.warn ? 'triangle-alert' : timed ? 'clock' : 'footprints'),
      ...note(trouble, 'triangle-alert'),
      ...noGoNote(facts),
    ],
    buttons: [CHANGE, END],
    spoken: spokenLine(northUp ? compass : facts, words),
  };
}

function hereText(facts: GuideFacts, setLine: string | null | undefined, canNudge: boolean): PanelText {
  const buttons =
    facts.kind === 'sos' ? [CALL, DONE]
    : facts.kind === 'peer' && canNudge ? [NUDGE, DONE]
    : [{ ...DONE, look: 'main' as const }, CHANGE];
  return plain({ ...hereWords(facts), button: '' }, buttons, [...note(setLine, 'clock'), ...noGoNote(facts)]);
}

/** The words and the buttons of one state. Pure, so each row of the design has a test. */
export function panelText(view: GuidePanelView, options: PanelOptions): PanelText {
  switch (view.state) {
    case 'go':
      return goText(view.facts, options);
    case 'near': {
      const info = isPerson(view.facts.kind) ? guideWords(view.facts).info : null;
      return plain({ ...nearWords(view.facts), button: '' }, [CHANGE, END], [...note(info?.text, info?.warn ? 'triangle-alert' : 'clock'), ...noGoNote(view.facts)]);
    }
    case 'here':
      return hereText(view.facts, view.setLine, options.canNudge);
    case 'finding':
      return plain(GUIDE_MESSAGE.finding(view.kind, view.name), [CHANGE, END]);
    case 'no-fix':
      return withMain(GUIDE_MESSAGE.noFix(), 'retry');
    case 'precise-off':
      return withMain(GUIDE_MESSAGE.preciseOff(), 'settings');
    case 'no-permission':
      return withMain(GUIDE_MESSAGE.noPermission(view.kind, view.name), 'settings');
    case 'location-off':
      return withMain(GUIDE_MESSAGE.locationOff(view.kind, view.name), 'turn-on-location');
    case 'far':
      return withMain(GUIDE_MESSAGE.far(view.distanceM, view.units), 'directions');
    case 'no-spot':
      return withMain(GUIDE_MESSAGE.noSpot(view.name), 'change');
    case 'gone': {
      const message = goneMessage(view.kind, view.name, view.onlyPosition);
      if (view.kind !== 'peer') return withMain(message, 'change');
      return options.canNudge ? plain(message, [NUDGE, CHANGE, END]) : withMain({ ...message, button: GUIDE_BUTTON.change }, 'change');
    }
  }
}

const NAME_MAX = 40;
/** With large text on a short screen. */
const TIGHT_NAME_MAX = 24;
/** The button above the panel stays on one line, or it takes the room of the arrow. */
const BUTTON_NAME_MAX = 12;
const RTL = /[\u0590-\u08ff\ufb1d-\ufefc]/;

/**
 * A name inside a sentence. A very long one is cut, so the sentence keeps its end ("... stopped sharing"). An Arabic or
 * Hebrew one is isolated (FSI, PDI) after a left-to-right mark, so it does not turn the sentence around. The screen reader gets the name as it is.
 */
export function nameInSentence(name: string, max = NAME_MAX): string {
  const letters = Array.from(name);
  const short = letters.length > max ? `${letters.slice(0, max - 1).join('').trimEnd()}…` : name;
  return RTL.test(short) ? `\u200e\u2068${short}\u2069` : short;
}

function withShortName(view: GuidePanelView, max?: number): GuidePanelView {
  if ('facts' in view) return { ...view, facts: { ...view.facts, name: nameInSentence(view.facts.name, max) } };
  return 'name' in view ? { ...view, name: nameInSentence(view.name, max) } : view;
}

/** U+2004, a third of an em. The space of Clash Display is too narrow to part two words. */
const GAP = '\u2004';

const SHORT_SCREEN = 700;
const NARROW_SCREEN = 350;

/** The unit and "about" beside the number. */
const UNIT_SCALE = 0.4;
/** Width in em, a little more than Clash Display Bold needs. All digits count the same, so the size holds still while they change. */
const emOf = (text: string) => Array.from(text).reduce((sum, c) => sum + (/[.,\u2004]/.test(c) ? 0.34 : /[a-z]/.test(c) ? (c === 'm' ? 1.01 : 0.6) : 0.74), 0);

/** As large as the line allows: 88, 64 on a short screen, 52 there with large text. */
export function numberSize({ about, value, unit }: Pick<GuideWords, 'about' | 'value' | 'unit'>, room: number, short: boolean, largeText: boolean): number {
  const most = short ? (largeText ? 52 : 64) : 88;
  const beside = (about ? `about${GAP}` : '') + (unit ? GAP + unit : '');
  return Math.min(most, Math.floor(room / (emOf(value) + emOf(beside) * UNIT_SCALE)));
}

/**
 * `view` one step late when its state changes: the old words fade out, then the new ones fade in, so two texts never
 * stand on each other. A new word or number inside one state shows at once.
 */
function useTextSwap(view: GuidePanelView, reduceMotion: boolean) {
  const [shown, setShown] = useState(view);
  const swapping = shown.state !== view.state && !reduceMotion;
  if (!swapping && shown !== view) setShown(view);
  const opacity = useSharedValue(1);
  const swap = useEffectEvent(() => setShown(view));
  useEffect(() => {
    opacity.set(withTiming(swapping ? 0 : 1, { duration: durationEffects.fast }));
    if (!swapping) return;
    const id = setTimeout(() => swap(), durationEffects.fast);
    return () => clearTimeout(id);
  }, [swapping, opacity]);
  const fade = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  return { shown: swapping ? shown : view, fade };
}

/**
 * The ground is one screen high and slides, so the panel grows and shrinks without a new layout for each frame. The
 * words and SOS stand still. Until the first layout it simply fills the panel.
 */
function useGround(screenHeight: number, reduceMotion: boolean) {
  const height = useSharedValue(0);
  const [measured, setMeasured] = useState(false);
  const onLayout = (event: LayoutChangeEvent) => {
    const next = event.nativeEvent.layout.height;
    height.set(measured && !reduceMotion ? withTiming(next, { duration: durationSpatial.med, easing: Easing.bezier(...easing.out.bezier) }) : next);
    if (!measured) setMeasured(true);
  };
  const slide = useAnimatedStyle(() => ({ transform: [{ translateY: screenHeight - height.get() }] }), [screenHeight]);
  return { onLayout, style: measured ? [{ height: screenHeight }, slide] : { top: 0 } };
}

export interface GuidePanelProps {
  /** The key of the place. With another place the screen reader starts at the words again. */
  placeKey: string;
  view: GuidePanelView;
  /** The face that shows now. Leave it out while there is only the arrow: then there is no button and no handle. */
  face?: 'arrow' | 'map';
  /** Offers "See Hollow? Face it and tap" above the panel. */
  canFaceIt?: boolean;
  /** Null when nobody can get the push, for example without a crew. */
  nudge?: GuideNudge | null;
  /** The crew that an SOS goes to. */
  crewId: string | null;
  /** True while "Where to?" is open. When it closes, the screen reader goes back to the button that opened it. */
  sheetOpen?: boolean;
  onAction: (action: GuidePanelAction) => void;
  /** A tap on the words asks to hear them again. */
  onSay: (line: string) => void;
}

function focusOn(node: Parameters<typeof findNodeHandle>[0]) {
  const handle = findNodeHandle(node);
  if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
}

export default function GuidePanel({
  placeKey,
  view,
  face,
  canFaceIt = false,
  nudge = null,
  crewId,
  sheetOpen = false,
  onAction,
  onSay,
}: GuidePanelProps) {
  const t = useTokens();
  const styles = useStyles();
  const largeText = useLargeText();
  const reduceMotion = useReduceMotion();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const short = height < SHORT_SCREEN;
  const narrow = width < NARROW_SCREEN;
  const { shown, fade } = useTextSwap(view, reduceMotion);
  const ground = useGround(height, reduceMotion);

  const tight = largeText && short;
  const options = { northUp: face === 'map' && reduceMotion, tight, canNudge: nudge !== null };
  const text = panelText(withShortName(shown, tight ? TIGHT_NAME_MAX : undefined), options);
  const { spoken } = panelText(shown, options);
  const answer = shown.state === 'gone' || shown.state === 'here' ? (nudge?.message ?? null) : null;
  useAnnounceIos(answer);

  // PressableScale and Button hand a ref on to their Pressable, but their prop types do not name it: hence the spreads below.
  const wordsRef = useRef<ComponentRef<typeof View>>(null);
  const changeRef = useRef<ComponentRef<typeof View>>(null);
  /** The place when "Where to?" opened. Null once the screen reader is back on the panel. */
  const openedAt = useRef<string | null>(null);
  useEffect(() => {
    if (sheetOpen) {
      openedAt.current ??= placeKey;
      return;
    }
    if (openedAt.current === null) return focusOn(wordsRef.current);
    // The sheet covers the panel until it has slid out. After a pick the place is new, and the words come first again.
    const id = setTimeout(() => {
      const picked = openedAt.current !== placeKey;
      openedAt.current = null;
      focusOn(picked ? wordsRef.current : (changeRef.current ?? wordsRef.current));
    }, durationSpatial.slow);
    return () => clearTimeout(id);
  }, [placeKey, sheetOpen]);

  // With this, "Change place", "End" and SOS share one line on a 320 dp screen at every text size.
  const buttonScale = narrow ? DISPLAY_SCALE : MAX_FONT_SCALE;
  const inset = { paddingLeft: insets.left, paddingRight: insets.right };
  return (
    <View pointerEvents="box-none">
      {canFaceIt && 'facts' in shown ? (
        <View style={[styles.faceItRow, inset]} pointerEvents="box-none">
          <Button
            label={GUIDE_BUTTON.faceIt(nameInSentence(shown.facts.name, BUTTON_NAME_MAX))}
            accessibilityLabel={GUIDE_BUTTON.faceIt(shown.facts.name)}
            variant="secondary"
            onPress={() => onAction('face-it')}
            maxFontSizeMultiplier={buttonScale}
            style={[styles.faceIt, narrow && styles.slim]}
          />
        </View>
      ) : null}
      <View style={inset} onLayout={ground.onLayout}>
        <Animated.View style={[styles.ground, ground.style]} pointerEvents="none">
          {face && text.go ? <View style={styles.handle} /> : null}
        </Animated.View>
        <Animated.View style={[styles.body, { paddingBottom: insets.bottom + t.spacing[2] }, fade]}>
          {/* One stop for the screen reader: a number alone says nothing. */}
          <PressableScale
            {...{ ref: wordsRef }}
            onPress={() => onSay(spoken)}
            // It is text, not a button: a tap only says it again.
            pressedScale={1}
            android_ripple={undefined}
            accessible
            accessibilityLabel={spoken}
          >
            {text.go ? (
              <GoWords
                words={text.go}
                size={numberSize(text.go, width - insets.left - insets.right - 2 * t.spacing[4], short, largeText)}
                name={'facts' in shown ? shown.facts.name : ''}
                narrow={narrow}
                besideButton={!!face}
                nameLines={tight && text.go.trouble ? 1 : 2}
              />
            ) : (
              <MessageWords title={text.title} body={text.body} />
            )}
            {text.notes.map((n) => (
              <Note key={n.text} {...n} />
            ))}
          </PressableScale>
          {answer ? (
            <View accessible accessibilityLabel={answer} accessibilityLiveRegion="polite" accessibilityRole={nudge?.status === 'error' ? 'alert' : undefined}>
              <Note text={answer} icon={nudge?.status === 'error' ? 'triangle-alert' : 'check'} />
            </View>
          ) : null}
          {face && text.go ? <FaceButton face={face} narrow={narrow} onPress={() => onAction('face')} /> : null}
          <View style={[styles.row, short && styles.rowShort]}>
            {text.buttons.map(({ action, label, look }) => {
              const sending = action === 'nudge' && nudge?.status === 'sending';
              const name = 'facts' in shown ? shown.facts.name : 'name' in shown ? shown.name : '';
              // Three buttons take two lines. The first keeps a line of its own, so its spinner moves no other button.
              const ownLine = text.buttons.length > 2 && look === 'main';
              return (
                <View key={action} style={ownLine && styles.ownLine}>
                  <Button
                    {...(action === 'change' ? { ref: changeRef } : null)}
                    {...(action === 'nudge' ? { accessibilityHint: FIND_FRIEND_COPY.nudgeHint(name) } : null)}
                    label={label}
                    variant={VARIANT[look]}
                    onPress={() => onAction(action)}
                    loading={sending}
                    disabled={action === 'nudge' && nudge?.status === 'sent'}
                    maxFontSizeMultiplier={buttonScale}
                    style={[styles.button, narrow && styles.slim, look === 'quiet' && styles.quiet]}
                  />
                </View>
              );
            })}
          </View>
        </Animated.View>
        <View style={[styles.sos, { left: insets.left, right: insets.right }]} pointerEvents="box-none">
          <SosControl crewId={crewId} bottomInset={insets.bottom} />
        </View>
      </View>
    </View>
  );
}

const VARIANT = { main: 'primary', second: 'secondary', quiet: 'utility', danger: 'danger' } as const;

interface GoWordsProps {
  words: GuideWords;
  /** Of the number: numberSize(). */
  size: number;
  name: string;
  narrow: boolean;
  besideButton: boolean;
  nameLines: number;
}

function GoWords({ words, size, name, narrow, besideButton, nameLines }: GoWordsProps) {
  const styles = useStyles();
  // It takes the line height of the number, or the line would jump with "about".
  const unit = bigNumberType(size * UNIT_SCALE);
  return (
    <>
      <View style={besideButton && [styles.wordRow, narrow ? styles.besideIcon : styles.besideFace]}>
        <Text style={styles.word} maxFontSizeMultiplier={narrow ? 1.08 : DISPLAY_SCALE}>
          <DisplayWords text={words.word} fontSize={styles.word.fontSize} />
        </Text>
      </View>
      {/* It is as large as its line allows, so it does not grow with the text setting. */}
      <Text style={[bigNumberType(size), styles.number]} numberOfLines={1} maxFontSizeMultiplier={1}>
        {words.about ? <Text style={[unit, styles.unit]}>{`about${GAP}`}</Text> : null}
        {words.value}
        {words.unit ? <Text style={[unit, styles.unit]}>{GAP + words.unit}</Text> : null}
      </Text>
      <Text style={styles.name} numberOfLines={nameLines} maxFontSizeMultiplier={1.25}>
        <DisplayWords text={name} fontSize={styles.name.fontSize} />
      </Text>
    </>
  );
}

/** A long title takes the smaller role, so it does not push the picture off a small screen. */
const LONG_TITLE = 28;

function MessageWords({ title, body }: { title: string; body: string | null }) {
  const styles = useStyles();
  const role = title.length > LONG_TITLE ? styles.word : styles.title;
  return (
    <>
      <Text style={role} maxFontSizeMultiplier={DISPLAY_SCALE}>
        <DisplayWords text={title} fontSize={role.fontSize} />
      </Text>
      <Text style={styles.say} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {body?.replace('….', '…')}
      </Text>
    </>
  );
}

export function Note({ text, icon }: { text: string; icon: PanelNote['icon'] | 'check' }) {
  const t = useTokens();
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
  const warn = icon === 'triangle-alert';
  return (
    <View style={styles.note}>
      <View style={[styles.noteIcon, { height: NOTE_LINE * Math.min(fontScale, MAX_FONT_SCALE) }]}>
        <Sign name={icon} size={t.iconSize.sm} color={warn ? t.colors.accent.amber : t.colors.text.secondary} />
      </View>
      <Text style={[styles.noteText, warn && styles.noteWarn]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {text}
      </Text>
    </View>
  );
}

function FaceButton({ face, narrow, onPress }: { face: 'arrow' | 'map'; narrow: boolean; onPress: () => void }) {
  const styles = useStyles();
  const label = face === 'arrow' ? GUIDE_BUTTON.map : GUIDE_BUTTON.arrow;
  const icon = (size: number, color: string) => (face === 'arrow' ? <FestieIcon name="map" size={size} color={color} /> : <Sign name="arrow-up" size={size} color={color} />);
  const spoken = face === 'arrow' ? 'Show the map' : 'Show the big arrow';
  if (!narrow) {
    return (
      <Button label={label} accessibilityLabel={spoken} variant="utility" size="sm" icon={icon} onPress={onPress} maxFontSizeMultiplier={MAX_FONT_SCALE} style={[styles.faceButton, styles.quiet]} />
    );
  }
  return <IconButton style={[styles.faceButton, styles.quiet]} onPress={onPress} label={spoken} sign={icon} />;
}

/** Display text is large already, so it grows less than the rest. */
const DISPLAY_SCALE = 1.2;
const NOTE_LINE = 19;
const FACE_BUTTON = 44;
const PAD_TOP = 22;

const useStyles = makeStyles((t) => ({
  ground: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: t.radii.lg,
    borderTopRightRadius: t.radii.lg,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: t.colors.border.edge,
    backgroundColor: t.colors.bg.card,
  },
  handle: {
    position: 'absolute',
    top: t.spacing[2],
    alignSelf: 'center',
    width: 36,
    height: t.spacing[1],
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.border.input,
  },
  body: {
    paddingTop: PAD_TOP,
    paddingHorizontal: t.spacing[4],
  },
  wordRow: {
    minHeight: FACE_BUTTON,
    justifyContent: 'center',
  },
  besideFace: {
    paddingRight: 124,
  },
  besideIcon: {
    paddingRight: FACE_BUTTON + t.spacing[2],
  },
  faceButton: {
    position: 'absolute',
    top: PAD_TOP,
    right: t.spacing[4],
  },
  word: {
    ...typeStyle('heading'),
    color: t.colors.text.primary,
  },
  number: {
    color: t.colors.text.primary,
  },
  unit: {
    lineHeight: undefined,
  },
  name: {
    ...typeStyle('display-sm'),
    color: t.colors.text.primary,
    marginTop: t.spacing[1],
    // An Arabic name would go to the other edge, away from its distance.
    textAlign: 'left',
  },
  title: {
    ...typeStyle('display-lg'),
    color: t.colors.text.primary,
  },
  say: {
    ...typeStyle('body'),
    lineHeight: 22,
    color: t.colors.text.secondary,
    marginTop: t.spacing[1],
  },
  note: {
    flexDirection: 'row',
    gap: t.spacing[2],
    marginTop: t.spacing[1],
  },
  noteIcon: {
    justifyContent: 'center',
  },
  noteText: {
    ...typeStyle('label', 400, { brandFace: true }),
    lineHeight: NOTE_LINE,
    flex: 1,
    color: t.colors.text.secondary,
  },
  noteWarn: {
    ...typeStyle('label', 500, { brandFace: true }),
    lineHeight: NOTE_LINE,
    color: t.colors.text.primary,
  },
  // As high as SOS, which stands beside it. A button that does not fit goes to its own line.
  row: {
    minHeight: SOS_CONTROL_SIZE,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    alignContent: 'center',
    gap: t.spacing[2],
    marginTop: t.spacing[2],
    paddingRight: SOS_CLEARANCE + t.spacing[1],
  },
  rowShort: {
    marginTop: t.spacing[1],
  },
  ownLine: {
    width: '100%',
    alignItems: 'flex-start',
  },
  button: {
    minHeight: 52,
  },
  slim: {
    paddingHorizontal: t.spacing[3],
  },
  quiet: {
    borderWidth: 0,
    backgroundColor: t.colors.overlay[5],
  },
  faceItRow: {
    alignItems: 'center',
    paddingBottom: t.spacing[2],
  },
  faceIt: {
    marginHorizontal: t.spacing[4],
    backgroundColor: t.colors.bg.card,
  },
  sos: {
    position: 'absolute',
    top: 0,
    bottom: 0,
  },
}));

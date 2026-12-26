import { useEffect, useRef, type ReactNode } from 'react';
import { AccessibilityInfo, ScrollView, Share, Text, View, findNodeHandle, type HostInstance, type ViewProps } from 'react-native';
import type { Ionicons } from '@expo/vector-icons';
import { FIND_FRIEND_COPY } from '@festie/shared/constants';
import { useNudge } from '@festie/shared/hooks';
import { MAP_COPY, placeShareText, type MapPlace } from '@festie/shared/utils';
import type { DockAction, DockButton, DockCard, DockRow } from '@festie/shared/utils/mapDock';
import { useAnnounce } from '../../hooks/useAnnounce';
import { useHaptics } from '../../hooks/useHaptics';
import { makeStyles, typeScaleCap, typeStyle, useLargeText, useTokens } from '../../hooks/useTokens';
import Button from '../Button';
import EndFade, { useScrollMore } from '../EndFade';
import FestieIcon from '../FestieIcon';
import IconButton from '../IconButton';
import PressableScale from '../PressableScale';
import Sign from '../Sign';
import { Mark, MapRow, RowGround, SOS_ROOM, type OnAct } from './MapParts';
import { MapShareStrip } from './MapCrew';

interface MapDockCardProps {
  card: DockCard;
  /** The names of live friends by id, for the faces of "… are here". */
  names: ReadonlyMap<string, string>;
  /** The crew that a nudge goes to. */
  crewId: string | null;
  /** The round SOS button stands over the end of the last row. */
  sos: boolean;
  /** "Your crew" and a tapped group: every row opens a person, and no button is the one main action. */
  crew?: boolean;
  /** Touch handlers for the part that scrolls. */
  body: ViewProps;
  onAct: OnAct;
  onClose: () => void;
}

/**
 * The one card of the map: what it is, how far, a body that scrolls, and a last row that stays in place.
 * It fills the dock, so it returns its three parts side by side for the dock to lay out.
 */
export default function MapDockCard({ card, names, crewId, sos, crew = false, body, onAct, onClose }: MapDockCardProps) {
  const t = useTokens();
  const s = useStyles();
  const { more, scrollProps } = useScrollMore(true);
  // At large text the distance scrolls with the rows, so title and distance never push the last row out of the dock.
  const large = useLargeText();
  return (
    <>
      <CardHead card={card} onClose={onClose}>{large ? null : <CardSub card={card} />}</CardHead>
      <View style={s.body} {...body}>
        <ScrollView style={s.body} bounces={false} {...scrollProps}>
          {large ? (
            <View style={s.bodySub}>
              <CardSub card={card} />
            </View>
          ) : null}
          {card.rows.map((row) => {
            if (row.button) return <MapShareStrip key={row.key} row={row} onAct={onAct} />;
            if (row.act?.do === 'nudge') return <NudgeRow key={row.key} row={row} act={row.act} crewId={crewId} />;
            return <MapRow key={row.key} row={row} onAct={onAct} arrow={opensView(row)} roomy={crew} faces={facesOf(row, names)} />;
          })}
        </ScrollView>
      </View>
      <View style={[s.foot, sos && s.besideSos, !card.main && !sos && s.footEmpty]}>
        <EndFade visible={more} side="bottom" color={t.colors.bg.card} />
        {card.main ? <MainButton button={card.main} onAct={onAct} /> : null}
        {card.side ? <SideButton button={card.side} onAct={onAct} /> : null}
      </View>
    </>
  );
}

/** Rows that lead to another card have an arrow. "… are here" shows faces instead. */
const opensView = (row: DockRow) => row.act?.do === 'view' && row.key !== 'here';

function facesOf(row: DockRow, names: ReadonlyMap<string, string>): string[] | undefined {
  if (row.key !== 'here' || row.act?.do !== 'view') return undefined;
  const { view } = row.act;
  const ids = view.kind === 'crew' ? (view.ids ?? []) : view.kind === 'friend' ? [view.id] : [];
  return ids.flatMap((id) => names.get(id) ?? []);
}

/** Shares a place as a link that opens in any maps app. */
function share(place: MapPlace) {
  Share.share({ message: placeShareText(place) }).catch((err: unknown) => console.warn('MapDockCard share', err));
}

/** "3 min walk, 700 ft NE", or what to do when there is no distance. */
function CardSub({ card: { walk, sub } }: Pick<MapDockCardProps, 'card'>) {
  const s = useStyles();
  if (!walk && !sub) return null;
  return (
    <Text style={s.sub}>
      {walk ? <Text style={s.walk}>{walk}</Text> : null}
      {walk && sub ? ', ' : null}
      {sub}
    </Text>
  );
}

const shareSign = (size: number, color: string) => <Sign name="share-2" size={size} color={color} />;
const closeSign = (size: number, color: string) => <Sign name="x" size={size} color={color} />;

function CardHead({ card, onClose, children }: Pick<MapDockCardProps, 'card' | 'onClose'> & { children: ReactNode }) {
  const s = useStyles();
  const haptics = useHaptics();
  const title = useRef<HostInstance>(null);
  const { key, mark, share: place } = card;

  // A tap on the map opens the card outside the reader's focus, so focus goes to what was opened. It reads the name.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const node = title.current && findNodeHandle(title.current);
      if (node) AccessibilityInfo.setAccessibilityFocus(node);
    });
    return () => cancelAnimationFrame(frame);
  }, [key]);
  useEffect(() => {
    if (key.startsWith('peer:')) haptics.tap();
  }, [key, haptics]);

  return (
    <View style={s.head}>
      {mark ? (
        <View style={s.headMark}>
          <Mark mark={mark} large />
        </View>
      ) : null}
      <View style={s.headWords}>
        <Text
          ref={title}
          style={s.title}
          numberOfLines={2}
          maxFontSizeMultiplier={typeScaleCap('display-sm')}
          accessibilityRole="header"
          accessibilityLabel={card.title}
        >
          {card.title}
        </Text>
        {children}
      </View>
      {place ? <IconButton sign={shareSign} label={MAP_COPY.share} onPress={() => share(place)} /> : null}
      <IconButton sign={closeSign} label={MAP_COPY.close} onPress={onClose} />
    </View>
  );
}

/** One push to a friend that somebody looks for them. It is never queued and carries no position; the server limits it. */
function NudgeRow({ row, act, crewId }: { row: DockRow; act: Extract<DockAction, { do: 'nudge' }>; crewId: string | null }) {
  const s = useStyles();
  const haptics = useHaptics();
  const { send, status, message } = useNudge(crewId, act.userId, act.name);
  useEffect(() => {
    if (status === 'sent') haptics.success();
  }, [status, haptics]);
  useAnnounce(message);
  const wait = !crewId || status === 'sending' || status === 'sent';
  return (
    <RowGround
      act={act}
      onAct={() => void send()}
      words={[]}
      label={FIND_FRIEND_COPY.nudgeA11y(act.name)}
      disabled={wait}
      tall
    >
      <View style={s.nudge}>
        <Text style={[s.nudgeTitle, wait && s.nudgeWait]}>{row.title}</Text>
        <Text style={s.nudgeHint}>{message ?? FIND_FRIEND_COPY.nudgeHint(act.name)}</Text>
      </View>
    </RowGround>
  );
}

const MAIN_ICON: Partial<Record<DockAction['do'], keyof typeof Ionicons.glyphMap>> = {
  guide: 'arrow-up',
  locate: 'locate',
  'use-my-spot': 'locate',
  'call-911': 'call',
};
/** The dock's actions that change something for the crew are outlined: the aqua fill means "take me there". */
const OUTLINED = new Set<DockAction['do']>(['view', 'share-spot', 'use-my-spot']);

function MainButton({ button, onAct }: { button: DockButton; onAct: OnAct }) {
  const s = useStyles();
  const { act, label, name } = button;
  return (
    <Button
      style={s.main}
      label={label}
      accessibilityLabel={name}
      variant={act && OUTLINED.has(act.do) ? 'secondary' : 'primary'}
      icon={act ? MAIN_ICON[act.do] : undefined}
      loading={!act}
      onPress={() => act && onAct(act)}
      maxFontSizeMultiplier={LAST_ROW_CAP}
    />
  );
}

/** "Meet here" and "Meeting point": the flag over two words, beside the main button. */
function SideButton({ button, onAct }: { button: DockButton; onAct: OnAct }) {
  const t = useTokens();
  const s = useStyles();
  const { act, label, name } = button;
  if (!act) return null;
  return (
    <PressableScale style={s.side} onPress={() => onAct(act)} accessibilityRole="button" accessibilityLabel={name ?? label}>
      <FestieIcon name="meet" size={t.iconSize.md} color={t.colors.accent.aqua} />
      <Text style={s.sideText} maxFontSizeMultiplier={1.2}>
        {label}
      </Text>
    </PressableScale>
  );
}

/** The last row shares its width with SOS, so its words stop growing here. At that size "Meet here" is a row above. */
const LAST_ROW_CAP = 1.3;

const useStyles = makeStyles((t) => ({
  head: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingLeft: t.spacing[2],
  },
  headMark: {
    minHeight: 44,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'flex-start',
    marginRight: t.spacing[3],
    paddingTop: t.spacing[1],
  },
  headWords: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    justifyContent: 'center',
    paddingVertical: t.spacing[1],
  },
  title: {
    ...typeStyle('display-sm'),
    color: t.colors.text.primary,
  },
  sub: {
    ...typeStyle('label', 400, { brandFace: true, tabular: true }),
    color: t.colors.text.secondary,
    marginTop: 2,
  },
  walk: {
    ...typeStyle('label', 600, { brandFace: true, tabular: true }),
    color: t.colors.text.primary,
  },
  body: {
    flexGrow: 0,
    flexShrink: 1,
  },
  bodySub: {
    paddingHorizontal: t.spacing[2],
  },
  foot: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    marginTop: t.spacing[1],
  },
  besideSos: {
    paddingRight: SOS_ROOM,
  },
  footEmpty: {
    minHeight: 0,
  },
  main: {
    flex: 1,
    minHeight: 52,
  },
  side: {
    minWidth: 64,
    height: 52,
    paddingHorizontal: t.spacing[1],
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: t.colors.border.input,
    borderRadius: t.radii.default,
  },
  sideText: {
    ...typeStyle('caption', 600),
    color: t.colors.text.primary,
  },
  nudge: {
    flex: 1,
  },
  nudgeTitle: {
    ...typeStyle('label', 600, { brandFace: true }),
    color: t.colors.text.primary,
  },
  nudgeWait: {
    color: t.colors.text.disabled,
  },
  nudgeHint: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
}));

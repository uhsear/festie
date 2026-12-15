import { isValidElement, useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, View, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { FestivalSet } from '@festie/shared/types';
import {
  artistDisplayName,
  fmtStartsIn,
  fmtTimeLeft,
  fmtZonedClock,
  fmtZonedWeekday,
  festivalStartCopy,
  festivalTint,
  LIVE_CARD_LIMIT,
  startsInIsRelative,
  formatBatteryLabel,
  lostContactLabel,
  timeAgo,
  type ActiveMeet,
  type CrewWhereabout,
  type NowNextSelection,
  type StageWalk,
} from '@festie/shared/utils';
import { COPY, PRIORITY_SYMBOLS, wrapUpBalanceLine } from '@festie/shared/constants';
import { makeStyles, typeScaleCap, typeStyle, useLargeText, useTokens, iconSize } from '../hooks/useTokens';
import { priorityColor } from '../lib/priorityColor';
import { priorityIconName } from '../lib/prioritySymbol';
import AppPressable from './AppPressable';
import Avatar from './Avatar';
import Button from './Button';
import LiveDot from './LiveDot';
import SectionLabel from './SectionLabel';
import { ArtistNameRuns, artistOpenActions } from './ArtistName';
import SetChangeEnter from './SetChangeEnter';

/**
 * Building blocks of the day-of Now & Next screen (app/festival-mode.tsx):
 * the NOW/NEXT hero, crew whereabouts, the meeting point and Up Next. Every
 * time is in the festival zone and every figure is tabular.
 */

// The upcoming countdown turns amber when a set is this close.
const IMMINENT_MIN = 5;
// A live set this close to its end turns danger red (amber is off palette on the live card), so the one to leave for stands out among concurrent cards.
const ENDING_SOON_MIN = 10;
const MAX_CREW_ROWS = 5;

type IconName = keyof typeof Ionicons.glyphMap;

/** Small stand-in for the Wrap poster (9:16, festival tint). Decorative; the Wrap button carries the action. */
function WrapThumb({ festivalName }: { festivalName?: string }) {
  const s = useStyles();
  const tint = festivalTint(festivalName);
  return (
    <View
      testID="fm-wrap-thumb"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[s.wrapThumb, { backgroundColor: tint.bg, borderTopColor: tint.active }]}
    />
  );
}

function Quiet({
  icon,
  title,
  body,
  action,
  lead,
}: {
  icon: IconName | ReactNode;
  title: string;
  body?: string;
  action?: ReactNode;
  lead?: string;
}) {
  const t = useTokens();
  const s = useStyles();
  return (
    <View style={s.card}>
      {lead ? (
        <Text style={s.leadCountdownLg} testID="fm-lead-countdown" maxFontSizeMultiplier={typeScaleCap('display-lg')}>
          {lead}
        </Text>
      ) : null}
      <View style={s.quietRow}>
        {isValidElement(icon) ? icon : <Ionicons name={icon as IconName} size={iconSize.md} color={t.colors.text.muted} />}
        <View style={s.flex}>
          <Text style={s.quietTitle} maxFontSizeMultiplier={typeScaleCap('title')}>
            {title}
          </Text>
          {body ? <Text style={s.secondary}>{body}</Text> : null}
        </View>
      </View>
      {action}
    </View>
  );
}

interface HeroProps {
  selection: NowNextSelection;
  nowMs: number;
  timeZone?: string;
  b2bSeparator?: string;
  lineupMode: boolean;
  getStageName: (stageId: string) => string | undefined;
  /** Resolved colour for a stage; drawn as the card's leading rail, never as text (raw stage hues fail contrast). */
  getStageColor?: (stageId: string) => string;
  /** Tints the Wrap thumbnail once the festival is over. Never rendered as text. */
  festivalName?: string;
  onOpenSet: (set: FestivalSet) => void;
  onBrowse: () => void;
  onWrap?: () => void;
  walk?: StageWalk | null;
  /** Which crewmates picked a set; null or absent hides the line. */
  getCrewLine?: (setId: string) => string | null;
}

export function NowHero({
  selection,
  nowMs,
  timeZone,
  b2bSeparator,
  lineupMode,
  getStageName,
  getStageColor,
  festivalName,
  onOpenSet,
  onBrowse,
  onWrap,
  walk,
  getCrewLine,
}: HeroProps) {
  const t = useTokens();
  const s = useStyles();
  const largeText = useLargeText();
  const { phase, current, upcoming, todayCount, startsAt, startsAtTimed, lineupEmpty } = selection;
  const [showAllLive, setShowAllLive] = useState(false);
  const moreLive = current.length - LIVE_CARD_LIMIT;
  const shownLive = showAllLive ? current : current.slice(0, LIVE_CARD_LIMIT);
  const live = current.length > 0;
  const next = upcoming[0];
  const name = (set: FestivalSet) => artistDisplayName(set, b2bSeparator);
  const heading = phase === 'before' ? COPY.nowNext.comingUp : lineupMode ? 'Now on the lineup' : 'Now';
  const stageRail = (stageId: string) => {
    const color = getStageColor?.(stageId);
    return color ? <View pointerEvents="none" style={[s.rail, { backgroundColor: color }]} /> : null;
  };

  let body: ReactNode;
  if (live) {
    const liveCards = shownLive.map(({ set, end, priority }) => {
      const stage = getStageName(set.stageId) || '';
      const endingSoon = end - nowMs <= ENDING_SOON_MIN * 60_000;
      const crewLine = getCrewLine?.(set.id);
      return (
        <SetChangeEnter key={set.id}>
        <AppPressable
          style={[s.card, s.liveCard]}
          onPress={() => onOpenSet(set)}
          accessibilityRole="button"
          accessibilityLabel={`${name(set)} playing now${stage ? ` at ${stage}` : ''}, ${fmtTimeLeft(end, nowMs)}${priority ? `, ${PRIORITY_SYMBOLS[priority].label}` : ''}.${crewLine ? ` ${crewLine}.` : ''} Open details`}
          {...artistOpenActions(set, b2bSeparator)}
        >
          {stageRail(set.stageId)}
          <Text style={s.artist} maxFontSizeMultiplier={typeScaleCap('heading')}>
            <ArtistNameRuns set={set} separator={b2bSeparator} displayFontSize={s.artist.fontSize} />
          </Text>
          {crewLine ? <Text style={s.secondary} testID="fm-crew-line">{crewLine}</Text> : null}
          <View style={[s.liveRow, largeText && s.liveRowStacked]}>
            <View style={s.flex}>
              <Text style={s.secondary}>{`${stage ? `${stage} · ` : ''}until ${fmtZonedClock(end, timeZone)}`}</Text>
              {priority ? (
                <View style={s.priorityRow} testID="fm-live-priority">
                  <Ionicons name={priorityIconName(priority)} size={iconSize.sm} color={priorityColor(t, priority)} />
                  <Text style={[s.secondary, { color: priorityColor(t, priority) }]}>{PRIORITY_SYMBOLS[priority].short}</Text>
                </View>
              ) : null}
            </View>
            <Text
              style={[s.leadCountdown, endingSoon && s.countdownEndingSoon]}
              testID="fm-lead-countdown"
              maxFontSizeMultiplier={typeScaleCap('heading')}
            >
              {fmtTimeLeft(end, nowMs)}
            </Text>
          </View>
        </AppPressable>
        </SetChangeEnter>
      );
    });
    body = (
      <>
        {liveCards}
        {moreLive > 0 ? (
          <Button
            label={showAllLive ? 'Show fewer live' : `Show ${moreLive} more live`}
            variant="ghost"
            onPress={() => setShowAllLive((v) => !v)}
            accessibilityState={{ expanded: showAllLive }}
          />
        ) : null}
      </>
    );
  } else if (phase === 'none' || (phase === 'during' && lineupEmpty)) {
    body = (
      <Quiet icon="calendar-outline" title="Set times aren't out yet" body="Now and next appear once the schedule is published." />
    );
  } else if (phase === 'before') {
    body = <Quiet icon="calendar-outline" {...festivalStartCopy(startsAt, startsAtTimed, nowMs, timeZone)} />;
  } else if (phase === 'after') {
    body = (
      <Quiet
        icon={<WrapThumb festivalName={festivalName} />}
        title="That's a wrap"
        body="The festival is over."
        action={onWrap ? <Button label={COPY.wrap.open} variant="secondary" onPress={onWrap} /> : undefined}
      />
    );
  } else if (!lineupMode && todayCount === 0) {
    body = (
      <Quiet
        icon="star-outline"
        title="No picks today"
        body={
          next
            ? `Your next pick is ${name(next.set)}, ${fmtStartsIn(next.start, nowMs, timeZone)}.`
            : 'Pick the sets you want to see today.'
        }
        action={<Button label="Browse the lineup" variant="secondary" onPress={onBrowse} />}
      />
    );
  } else if (next) {
    const stage = getStageName(next.set.stageId) || '';
    const imminent = Math.floor((next.start - nowMs) / 60_000) <= IMMINENT_MIN;
    const startsIn = fmtStartsIn(next.start, nowMs, timeZone);
    // Past 12 hours the countdown is already a weekday and clock, so a second clock would repeat it.
    const relative = startsInIsRelative(next.start, nowMs);
    const crewLine = getCrewLine?.(next.set.id);
    const walkA11y = walk ? `, ${walk.minutes} minute walk${walk.late ? ', leave now' : ''}` : '';
    body = (
      <SetChangeEnter key={next.set.id}>
      <AppPressable
        style={[s.card, s.railCard]}
        onPress={() => onOpenSet(next.set)}
        accessibilityRole="button"
        accessibilityLabel={`Next: ${name(next.set)}${stage ? ` at ${stage}` : ''}, ${startsIn}${walkA11y}.${crewLine ? ` ${crewLine}.` : ''} Open details`}
        {...artistOpenActions(next.set, b2bSeparator)}
      >
        {stageRail(next.set.stageId)}
        <SectionLabel style={s.flushLabel}>Next</SectionLabel>
        <Text style={s.artist} maxFontSizeMultiplier={typeScaleCap('heading')}>
          <ArtistNameRuns set={next.set} separator={b2bSeparator} displayFontSize={s.artist.fontSize} />
        </Text>
        {crewLine ? <Text style={s.secondary} testID="fm-crew-line">{crewLine}</Text> : null}
        <View style={s.nextRow}>
          {stage ? (
            <View style={s.walk}>
              <Ionicons name="walk-outline" size={iconSize.sm} color={t.colors.accent.aqua} />
              <Text style={s.walkText}>{walk ? `Head to ${stage} · ${walk.label}` : `Head to ${stage}`}</Text>
            </View>
          ) : null}
          <View style={s.countdownRow}>
            <Text
              testID="fm-lead-countdown"
              style={[s.countdown, (imminent || walk?.late) && s.countdownImminent]}
              maxFontSizeMultiplier={typeScaleCap('display-xl')}
            >
              {startsIn}
            </Text>
            {relative && <Text style={s.figureMuted}>{fmtZonedClock(next.start, timeZone)}</Text>}
          </View>
        </View>
      </AppPressable>
      </SetChangeEnter>
    );
  } else {
    body = (
      <Quiet
        icon="musical-notes-outline"
        title={lineupMode ? 'Nothing else on today' : 'No more picks today'}
        body={lineupMode ? undefined : "You've seen everything on your list."}
      />
    );
  }

  return (
    <View style={s.section}>
      <View style={s.headingRow}>
        {live ? (
          <View accessible accessibilityRole="header">
            <LiveDot label={heading.toUpperCase()} live={live} />
          </View>
        ) : (
          <SectionLabel style={s.flushLabel}>{heading}</SectionLabel>
        )}
      </View>
      {body}
    </View>
  );
}

/** One spoken phrase for the freshness group, so a crew row reads as a single stop. */
function freshnessA11y(row: CrewWhereabout): string | null {
  if (row.sos) return 'SOS';
  if (row.live === 'live') {
    const battery = formatBatteryLabel(row.battery);
    return battery ? `Live, battery ${battery}` : 'Live';
  }
  if (row.live === 'stale' && row.liveAt) return `Seen ${timeAgo(row.liveAt)}`;
  return row.lostAt ? lostContactLabel(row.lostAt) : null;
}

function Freshness({ row }: { row: CrewWhereabout }) {
  const t = useTokens();
  const s = useStyles();
  if (row.sos) {
    return (
      <View style={s.fresh} accessible accessibilityLabel={`${row.name}, SOS`}>
        <Ionicons name="alert-circle" size={iconSize.sm} color={t.colors.text.danger} />
        <Text style={s.sosTag}>SOS</Text>
      </View>
    );
  }
  if (row.live === 'live') {
    const battery = formatBatteryLabel(row.battery);
    return (
      <View style={s.fresh}>
        <View style={[s.dot, { backgroundColor: t.colors.confidence.live }]} />
        <Text style={s.freshText}>Live</Text>
        {battery ? (
          <Text style={s.freshMuted} accessibilityLabel={`Battery ${battery}`}>
            {` · ${battery}`}
          </Text>
        ) : null}
      </View>
    );
  }
  if (row.live === 'stale' && row.liveAt) {
    return (
      <View style={s.fresh}>
        <View style={[s.dot, s.ring, { borderColor: t.colors.confidence.aging }]} />
        <Text style={s.freshMuted}>Seen {timeAgo(row.liveAt)}</Text>
      </View>
    );
  }
  if (row.lostAt) {
    return (
      <View style={s.fresh}>
        <Text style={s.freshMuted}>{lostContactLabel(row.lostAt)}</Text>
      </View>
    );
  }
  return null;
}

export function CrewNow({ crewName, rows, onOpenCrew, onInviteCrew }: { crewName: string; rows: CrewWhereabout[]; onOpenCrew: () => void; onInviteCrew: () => void }) {
  const s = useStyles();
  const t = useTokens();
  const largeText = useLargeText();
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? rows : rows.slice(0, MAX_CREW_ROWS);
  const more = rows.length - MAX_CREW_ROWS;
  // Announce a crewmate's SOS once when it appears; the alert glyph alone is silent.
  const announcedSos = useRef(new Set<string>());
  useEffect(() => {
    const active = rows.filter((r) => r.sos);
    const fresh = active.filter((r) => !announcedSos.current.has(r.userId));
    announcedSos.current = new Set(active.map((r) => r.userId));
    if (fresh.length > 0) AccessibilityInfo.announceForAccessibility(`SOS from ${fresh.map((r) => r.name).join(', ')}`);
  }, [rows]);
  return (
    <View style={s.section}>
      <SectionLabel style={s.flushLabel}>{crewName}</SectionLabel>
      <View style={s.list}>
        {shown.length === 0 ? (
          <Text style={[s.secondary, s.listPad]}>Nobody else in your crew yet.</Text>
        ) : (
          shown.map((row, i) => (
            <View
              key={row.userId}
              style={[s.crewRow, i > 0 && s.divider, row.sos && s.crewRowSos]}
              accessible
              accessibilityLabel={[
                row.name,
                row.statusLabel ? `${row.statusLabel}${row.statusAt ? `, ${timeAgo(row.statusAt)}` : ''}` : 'No status yet',
                freshnessA11y(row),
              ]
                .filter(Boolean)
                .join(', ')}
            >
              <Avatar name={row.name} size="sm" />
              <View style={s.flex}>
                <Text style={s.rowTitle} numberOfLines={largeText ? undefined : 1}>
                  {row.name}
                </Text>
                <Text style={s.rowMeta} numberOfLines={largeText ? undefined : 2}>
                  {row.statusLabel ? `${row.statusLabel}${row.statusAt ? ` · ${timeAgo(row.statusAt)}` : ''}` : 'No status yet'}
                </Text>
                {largeText ? <Freshness row={row} /> : null}
              </View>
              {largeText ? null : <Freshness row={row} />}
            </View>
          ))
        )}
        {more > 0 ? (
          <AppPressable
            onPress={() => setExpanded((v) => !v)}
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: t.spacing[4] }}
          >
            <Text style={[s.rowMeta, { color: t.colors.accent.aqua }]}>{expanded ? 'Show fewer' : `Show ${more} more`}</Text>
          </AppPressable>
        ) : null}
      </View>
      {rows.length === 0 ? (
        <Button label="Invite your crew" icon="person-add" variant="secondary" onPress={onInviteCrew} />
      ) : (
        <Button label="Find your crew" icon="people" variant="secondary" onPress={onOpenCrew} />
      )}
    </View>
  );
}

export function MeetNow({
  meet,
  nowMs,
  timeZone,
  onOpen,
}: {
  meet: ActiveMeet | null;
  nowMs: number;
  timeZone?: string;
  onOpen: () => void;
}) {
  const t = useTokens();
  const s = useStyles();
  let when: string | null = null;
  if (meet?.atMs) {
    when = `${fmtZonedClock(meet.atMs, timeZone)} · ${meet.atMs > nowMs ? fmtStartsIn(meet.atMs, nowMs, timeZone) : 'now'}`;
  } else if (meet?.timeText) {
    when = meet.timeText;
  }
  return (
    <View style={s.section}>
      <SectionLabel style={s.flushLabel}>Where we meet</SectionLabel>
      <AppPressable
        style={[s.card, s.meetRow]}
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={
          meet
            ? `${meet.label}${meet.location ? `, ${meet.location}` : ''}${when ? `, ${when}` : ''}. Open`
            : 'No meeting point yet. Add one'
        }
      >
        <Ionicons
          name={meet?.kind === 'home-base' ? 'home-outline' : 'location-outline'}
          size={iconSize.md}
          color={t.colors.accent.aqua}
        />
        <View style={s.flex}>
          {meet ? (
            <>
              <Text style={s.meetTitle} maxFontSizeMultiplier={typeScaleCap('title')}>
                {meet.label}
              </Text>
              {meet.location && meet.location !== meet.label ? <Text style={s.secondary}>{meet.location}</Text> : null}
              {when ? <Text style={s.figure}>{when}</Text> : null}
            </>
          ) : (
            <>
              <Text style={s.rowTitle}>No meeting point yet</Text>
              <Text style={s.rowMeta}>Add one so the crew knows where to regroup.</Text>
            </>
          )}
        </View>
        <Ionicons name="chevron-forward" size={iconSize.sm} color={t.colors.text.secondary} />
      </AppPressable>
    </View>
  );
}

export function CrewPrompt({
  title,
  body,
  cta,
  onPress,
  live,
}: {
  title: string;
  body: string;
  cta?: string;
  onPress?: () => void;
  /** Announce the prompt when it appears: polite for loading, assertive for a failure. */
  live?: 'polite' | 'assertive';
}) {
  const t = useTokens();
  const s = useStyles();
  return (
    <View style={[s.card, s.section]} accessibilityLiveRegion={live}>
      <View style={s.quietRow}>
        <Ionicons name="people-outline" size={iconSize.md} color={t.colors.accent.aqua} />
        <View style={s.flex}>
          <Text style={s.quietTitle} accessibilityRole="header" maxFontSizeMultiplier={typeScaleCap('title')}>
            {title}
          </Text>
          <Text style={s.secondary}>{body}</Text>
        </View>
      </View>
      {cta ? <Button label={cta} onPress={onPress} /> : null}
    </View>
  );
}

export function CrewWrapUp({
  crewName,
  balance,
  balanceFailed = false,
  onSettle,
  onReform,
}: {
  crewName: string;
  /** Null until this crew's balances have loaded. */
  balance: number | null;
  balanceFailed?: boolean;
  onSettle: () => void;
  onReform: () => void;
}) {
  const t = useTokens();
  const s = useStyles();
  return (
    <View style={[s.card, s.section]}>
      <View style={s.quietRow}>
        <Ionicons name="people-outline" size={iconSize.md} color={t.colors.accent.aqua} />
        <View style={s.flex}>
          <Text style={s.quietTitle} accessibilityRole="header" maxFontSizeMultiplier={typeScaleCap('title')}>
            {COPY.wrap.crewName} with {crewName}
          </Text>
          <Text style={s.secondary}>{wrapUpBalanceLine(balance, balanceFailed)}</Text>
        </View>
      </View>
      <Button label={balance !== null && Math.abs(balance) > 0.01 ? 'Settle up' : 'See expenses'} onPress={onSettle} />
      <Button label="Manage crew" variant="secondary" onPress={onReform} />
    </View>
  );
}

export function UpNext({
  items,
  nowMs,
  timeZone,
  b2bSeparator,
  getStageName,
  onOpenSet,
  getCrewLine,
}: {
  items: NowNextSelection['upcoming'];
  nowMs: number;
  timeZone?: string;
  b2bSeparator?: string;
  getStageName: (stageId: string) => string | undefined;
  onOpenSet: (set: FestivalSet) => void;
  getCrewLine?: (setId: string) => string | null;
}) {
  const t = useTokens();
  const s = useStyles();
  const largeText = useLargeText();
  if (items.length === 0) return null;
  return (
    <View style={s.section}>
      <View style={s.headingRow}>
        <Ionicons name="play-skip-forward" size={iconSize.compact} color={t.colors.text.secondary} />
        <SectionLabel style={s.flushLabel}>Up next</SectionLabel>
      </View>
      <View style={s.list}>
        {items.map(({ set, start }, i) => {
          const name = artistDisplayName(set, b2bSeparator);
          const stage = getStageName(set.stageId) || '';
          const startsIn = fmtStartsIn(start, nowMs, timeZone);
          // Past 12 hours startsIn is already a weekday and clock, so the row shows the weekday under the time instead.
          const relative = startsInIsRelative(start, nowMs);
          const crewLine = getCrewLine?.(set.id);
          return (
            <AppPressable
              key={set.id}
              style={[s.nextItem, i > 0 && s.divider]}
              onPress={() => onOpenSet(set)}
              accessibilityRole="button"
              accessibilityLabel={`${name}${stage ? ` at ${stage}` : ''}, ${startsIn}.${crewLine ? ` ${crewLine}.` : ''} Open details`}
              {...artistOpenActions(set, b2bSeparator)}
            >
              <View style={largeText ? s.timeColLarge : s.timeCol}>
                <Text style={s.figure}>{fmtZonedClock(start, timeZone)}</Text>
                {relative ? null : <Text style={s.rowMeta}>{fmtZonedWeekday(start, timeZone)}</Text>}
              </View>
              <View style={s.flex}>
                <Text style={s.rowTitle}>
                  <ArtistNameRuns set={set} separator={b2bSeparator} />
                </Text>
                {stage ? (
                  <Text style={s.rowMeta} numberOfLines={1}>
                    {stage}
                  </Text>
                ) : null}
                {crewLine ? <Text style={s.rowMeta} testID="fm-crew-line">{crewLine}</Text> : null}
                {relative && largeText ? <Text style={s.startsIn}>{startsIn}</Text> : null}
              </View>
              {relative && !largeText ? <Text style={s.startsIn}>{startsIn}</Text> : null}
            </AppPressable>
          );
        })}
      </View>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  section: { gap: t.spacing[2] },
  flex: { flex: 1, minWidth: 0, gap: t.spacing[1] },
  headingRow: { flexDirection: 'row', alignItems: 'center', gap: t.spacing[2], minHeight: 20 },
  flushLabel: { marginBottom: 0 },
  card: {
    padding: t.spacing[4],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
    gap: t.spacing[2],
  },
  // Live is the one glowing state on this screen (Glow Means State).
  liveCard: {
    borderColor: t.colors.live.fill,
    paddingLeft: t.spacing[5],
    overflow: 'hidden',
  },
  railCard: { paddingLeft: t.spacing[5], overflow: 'hidden' },
  rail: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 6 },
  liveRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: t.spacing[3] },
  liveRowStacked: { flexDirection: 'column', alignItems: 'flex-start' },
  artist: { ...typeStyle('heading'), color: t.colors.text.primary },
  secondary: { ...typeStyle('label'), color: t.colors.text.secondary },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: t.spacing[3], rowGap: t.spacing[1] },
  leadCountdown: { ...typeStyle('heading', undefined, { tabular: true }), color: t.colors.text.primary },
  leadCountdownLg: { ...typeStyle('display-lg', undefined, { tabular: true }), color: t.colors.text.primary },
  wrapThumb: { width: 54, height: 96, borderRadius: t.radii.default, borderWidth: 1, borderColor: t.colors.border.default, borderTopWidth: 3 },
  figure: { ...typeStyle('numeral', 600), color: t.colors.text.primary },
  figureMuted: { ...typeStyle('numeral'), color: t.colors.text.secondary },
  nextRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    columnGap: t.spacing[4],
    rowGap: t.spacing[2],
    marginTop: t.spacing[1],
  },
  walk: { flexDirection: 'row', alignItems: 'center', gap: t.spacing[1], flexShrink: 1 },
  walkText: { ...typeStyle('label'), color: t.colors.text.primary, flexShrink: 1 },
  countdownRow: { flexDirection: 'row', alignItems: 'baseline', gap: t.spacing[2] },
  countdown: { ...typeStyle('display-xl', undefined, { tabular: true }), color: t.colors.accent.aqua },
  countdownImminent: { color: t.colors.accent.amber },
  countdownEndingSoon: { color: t.colors.text.danger },
  priorityRow: { flexDirection: 'row', alignItems: 'center', gap: t.spacing[1] },
  quietRow: { flexDirection: 'row', alignItems: 'flex-start', gap: t.spacing[3] },
  quietTitle: { ...typeStyle('title'), color: t.colors.text.primary },
  list: {
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
    overflow: 'hidden',
  },
  listPad: { padding: t.spacing[4] },
  divider: { borderTopWidth: 1, borderTopColor: t.colors.border.default },
  crewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[2],
    minHeight: 56,
  },
  rowTitle: { ...typeStyle('label', 600), color: t.colors.text.primary },
  rowMeta: { ...typeStyle('caption'), color: t.colors.text.secondary },
  fresh: { flexDirection: 'row', alignItems: 'center', gap: t.spacing[1] },
  dot: { width: 8, height: 8, borderRadius: 4 },
  ring: { backgroundColor: 'transparent', borderWidth: 2 },
  freshText: { ...typeStyle('caption', 600), color: t.colors.text.primary },
  freshMuted: { ...typeStyle('numeral'), color: t.colors.text.secondary },
  sosTag: { ...typeStyle('caption', 700), color: t.colors.text.danger },
  crewRowSos: { backgroundColor: t.colors.ring.coral },
  meetRow: { flexDirection: 'row', alignItems: 'center', gap: t.spacing[3], minHeight: 64 },
  meetTitle: { ...typeStyle('title'), color: t.colors.text.primary },
  nextItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    minHeight: 56,
  },
  timeCol: { width: 72 },
  timeColLarge: { minWidth: 72 },
  startsIn: { ...typeStyle('numeral'), color: t.colors.accent.aqua },
}));

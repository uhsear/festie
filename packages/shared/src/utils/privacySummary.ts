import { PRIVACY_COPY } from '../constants/privacyCopy';
import { DISCORD_COPY } from '../constants/discordCopy';

type PrivacyRowKey =
  | 'publicPage'
  | 'picksLinks'
  | 'paymentHandles'
  | 'liveLocation'
  | 'statusLocation'
  | 'discordPicks'
  | 'profile';

interface PrivacyRow {
  key: PrivacyRowKey;
  label: string;
  value: string;
  active: boolean;
  /** Short form for an off or empty row; it keeps any limit on what is known. `value` holds the whole sentence. */
  short?: string;
}

export function buildPrivacySummary(input: {
  user: {
    publicSchedule?: boolean;
    venmoHandle?: string | null;
    cashappCashtag?: string | null;
    paypalHandle?: string | null;
  } | null;
  shareIntent: { crewId: string; expiresAt: string; paused: boolean } | null;
  /** Server truth from GET /account/sharing. null while loading or when the call failed. */
  statusLocations: Array<{ crewId: string; crewName: string; capturedAt: string | null }> | null;
  /** Fallback when statusLocations is null: my row in the active crew. */
  myStatus: { latitude?: number | null; location_captured_at?: string | null } | null;
  crewNameById: (id: string) => string | null;
  activeCrewName: string | null;
  formatClock: (iso: string) => string;
  /** GET /account/sharing is in flight. Local data alone cannot say nothing is shared. */
  statusLoading?: boolean;
  /** GET /account/sharing failed. Another crew may still see the user's location. */
  statusFailed?: boolean;
  /** Share my picks in Discord, from GET /account/sharing. Leave undefined until known: the row is then left out. */
  discordSharing?: boolean;
}): { rows: PrivacyRow[]; canStop: boolean; statusKnown: boolean } {
  const { user, shareIntent, statusLocations, myStatus, crewNameById, activeCrewName, formatClock } = input;
  const statusKnown = !input.statusLoading && !input.statusFailed;
  const C = PRIVACY_COPY;

  const publicOn = user?.publicSchedule === true;
  const discordOn = input.discordSharing === true;
  const handles = [
    user?.venmoHandle ? 'Venmo' : null,
    user?.cashappCashtag ? 'Cash App' : null,
    user?.paypalHandle ? 'PayPal' : null,
  ].filter((h): h is string => h !== null);

  const liveOn = shareIntent !== null;
  let liveValue: string = C.liveLocation.off;
  if (shareIntent) {
    const crew = crewNameById(shareIntent.crewId) ?? 'your crew';
    const clock = formatClock(shareIntent.expiresAt);
    liveValue = shareIntent.paused ? C.liveLocation.paused(crew, clock) : C.liveLocation.on(crew, clock);
  }

  let statusOn: boolean;
  let statusValue: string = C.statusLocation.off;
  if (statusLocations) {
    statusOn = statusLocations.length > 0;
    const [first] = statusLocations;
    if (statusLocations.length > 1) statusValue = C.statusLocation.many(statusLocations.length);
    else if (first) {
      statusValue = first.capturedAt
        ? C.statusLocation.on(first.crewName, formatClock(first.capturedAt))
        : C.statusLocation.recent(first.crewName);
    }
  } else if (!statusKnown) {
    statusOn = input.statusFailed === true;
    statusValue = input.statusFailed ? C.statusLocation.unknown : C.statusLocation.checking;
  } else {
    statusOn = myStatus?.latitude != null;
    if (myStatus && statusOn) {
      const crew = activeCrewName ?? 'Your crew';
      statusValue = myStatus.location_captured_at
        ? C.statusLocation.on(crew, formatClock(myStatus.location_captured_at))
        : C.statusLocation.recent(crew);
    }
  }

  const rows: PrivacyRow[] = [
    {
      key: 'publicPage',
      label: C.publicPage.label,
      value: publicOn ? C.publicPage.on : C.publicPage.off,
      active: publicOn,
      short: publicOn ? undefined : C.shortOff,
    },
    { key: 'picksLinks', label: C.picksLinks.label, value: C.picksLinks.value, active: false },
    {
      key: 'paymentHandles',
      label: C.paymentHandles.label,
      value: handles.length ? C.paymentHandles.some(handles.join(' · ')) : C.paymentHandles.none,
      active: handles.length > 0,
      short: handles.length ? undefined : C.shortNone,
    },
    {
      key: 'liveLocation',
      label: C.liveLocation.label,
      value: liveValue,
      active: liveOn,
      short: liveOn ? undefined : C.shortOffDevice,
    },
    {
      key: 'statusLocation',
      label: C.statusLocation.label,
      value: statusValue,
      active: statusOn,
      // Only the server can say no crew has it: the local fallback sees the open crew alone.
      short: statusLocations?.length === 0 ? C.shortNone : undefined,
    },
    ...(input.discordSharing === undefined
      ? []
      : [
          {
            key: 'discordPicks' as const,
            label: DISCORD_COPY.shareRowLabel,
            value: discordOn ? C.discordPicks.on : C.discordPicks.off,
            active: discordOn,
            short: discordOn ? undefined : C.shortOff,
          },
        ]),
    { key: 'profile', label: C.profile.label, value: C.profile.value, active: false },
  ];
  return { rows, canStop: publicOn || liveOn || statusOn || discordOn, statusKnown };
}

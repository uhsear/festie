export type Priority = 'must' | 'want-to-see' | 'maybe';

/**
 * Amenity category for festival site-map pins (matches the backend
 * `AMENITY_TYPES` enum in lib/schemas.ts). Drives the marker glyph/color.
 */
export type AmenityType =
  | 'water'
  | 'medical'
  | 'toilet'
  | 'food'
  | 'atm'
  | 'entrance'
  | 'exit'
  | 'info'
  | 'charging';

/**
 * Festival site-map config (M6). Additive + nullable on the Festival; `null`
 * (or absent) means "not mapped yet" and the map UI keeps its fallback. ALL
 * coordinates are GeoJSON order [longitude, latitude]. Mirrors the backend Zod
 * `festivalMapConfigSchema` shape (lib/schemas.ts) — kept as a hand-written type
 * here so mobile/web can import it without pulling in zod at runtime.
 */
export interface FestivalMapConfig {
  version: 1;
  /** [lng, lat] initial camera centre. */
  center?: [number, number];
  /** [[west, south], [east, north]] — SW corner then NE corner, each [lng, lat]. */
  bounds?: [[number, number], [number, number]];
  /** GeoJSON FeatureCollection of amenity Points. */
  amenities?: {
    type: 'FeatureCollection';
    features: Array<{
      type: 'Feature';
      geometry: { type: 'Point'; coordinates: [number, number] };
      properties: { id: string; amenityType: AmenityType; label: string };
    }>;
  };
  /** GeoJSON FeatureCollection of zone Polygons. */
  zones?: {
    type: 'FeatureCollection';
    features: Array<{
      type: 'Feature';
      geometry: { type: 'Polygon'; coordinates: [number, number][][] };
      properties?: Record<string, unknown>;
    }>;
  };
  /** Georeferenced site-plan image overlay. */
  siteplan?: {
    imageUrl: string;
    corners: [[number, number], [number, number], [number, number], [number, number]];
    opacity: number;
  };
  /**
   * Offline VECTOR basemap (Phase 3A). When present, the map renders a PMTiles
   * vector basemap (read via the `pmtiles://` protocol) instead of the online OSM
   * raster tiles — so a downloaded/CDN-hosted `.pmtiles` archive can back the map
   * with little/no network. ADDITIVE + nullable: absent ⇒ the map keeps TODAY's
   * online OSM raster style unchanged (graceful fallback). `pmtilesUrl` is always an
   * https URL to a `.pmtiles` archive (the server stores a typed /tiles/ path as an absolute URL); `attribution` is optional basemap credit.
   */
  offlineBasemap?: {
    pmtilesUrl: string;
    attribution?: string;
  };
}

// SINGLE-SOURCING NOTE (Phase 3): NOT aliased to api.gen.ts
// `components['schemas']['Festival']`. That generated type is the FULL getById
// document (carries `stages`/`days`, no `description`/`image`/`startDate`/
// `endDate`); this is the lighter client metadata model. Different shapes — kept
// hand-written so consumers don't churn.
export interface Festival {
  id: string;
  name: string;
  description?: string;
  image?: string;
  startDate: string;
  endDate: string;
  location?: string;
  b2bSeparator?: string;
  /** null = draft, visible to admins only. */
  publishedAt?: string | null;
  /** Public page slug (festie.us/f/<slug>); null or absent for drafts and old servers. */
  slug?: string | null;
  /** Links editions of one recurring festival; null or absent when the festival is in no series. */
  seriesId?: string | null;
  /** When the festival was archived: kept for good, read-only. Null or absent while it is active (and from old servers). */
  archivedAt?: string | null;
  /**
   * Optional IANA time-zone id (e.g. `America/New_York`). When present, set
   * reminders are anchored in the festival's zone so they fire at the right
   * real-world instant for attendees whose phones are in another zone. Absent →
   * time math falls back to the device-local frame (see resolveFestivalTimeZone).
   */
  timeZone?: string;
  /**
   * Venue coordinates (degrees), geocoded on the server from `location`. The map
   * centres here when the festival has no map-config camera and no pins, and the
   * weather card reads them. `null`/absent when the location could not be found.
   */
  latitude?: number | null;
  longitude?: number | null;
  /**
   * M6 festival site-map config (serializer key `mapConfig`; DB column
   * `map_config` jsonb). `null`/absent = "not mapped yet" fallback. Additive +
   * backward-compatible — legacy festivals omit it and keep working.
   */
  mapConfig?: FestivalMapConfig | null;
  /** The announced lineup, in billing order. Absent on servers from before migration 104. */
  lineup?: LineupEntry[];
  /** From the festival list only: set times out, days only, or lineup only. Null or absent when no acts are out. */
  scheduleProgress?: 'times' | 'days' | 'lineup' | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * One billing line of the announced lineup (festivals.lineup). Whether it is scheduled is derived
 * from the sets (utils/lineupCover.ts), never stored.
 */
export interface LineupEntry {
  /** Server-made (`lu-<uuid>`) or a client-sent id. Stable across renames and re-pastes. */
  id: string;
  /** 1-8 artists; B2B order is kept. */
  artists: Artist[];
  /** The name on the poster, when it differs from the joined artist names. */
  displayName: string | null;
  /** 1 is the top line of the poster; null means no tier. */
  tier: number | null;
  /** YYYY-MM-DD; null means "Day TBA". */
  dayDate: string | null;
  status: 'announced' | 'cancelled';
  /** YYYY-MM-DD in the festival time zone. The server stamps it; clients never set it. */
  announcedAt: string;
  /** Sets linked by hand, at most 10. */
  linkedSetIds: string[];
}

// SINGLE-SOURCING NOTE (Phase 3): NOT aliased to api.gen.ts
// `components['schemas']['Stage']`. The generated type is the narrower
// stage-inside-festival-document projection (`color: string | null`, no
// `festivalId`/`createdAt`/`updatedAt`); this domain model adds those + uses
// `color?`. Kept hand-written.
export interface Stage {
  id: string;
  name: string;
  color?: string;
  festivalId: string;
  /**
   * M6 stage pin coords (degrees). `null`/absent when the stage has no pin.
   * latitude -90..90, longitude -180..180. Additive + backward-compatible —
   * legacy stages omit these and render without a pin.
   */
  latitude?: number | null;
  longitude?: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface FestivalDay {
  id: string;
  festivalId: string;
  date: string;
  label?: string;
  dayIndex?: number;
  createdAt: string;
  updatedAt: string;
}

export interface Artist {
  id?: string;
  name: string;
  photo?: string;
  genres?: string[];
  links?: Record<string, string>;
}

// SINGLE-SOURCING NOTE (Phase 3): NOT aliased to api.gen.ts
// `components['schemas']['FestivalSet']`. The generated type is the narrower
// serialized set (nullable `startTime`/`endTime`/`stageId`, no `festivalId`/
// `stageName`/`date`/`dayIndex`/`createdAt`/`updatedAt`); this domain model is a
// superset with required times. Kept hand-written.
export interface SetMovedFrom {
  dayIndex: number;
  stageId: string | null;
  start: string | null;
  end: string | null;
}

export interface FestivalSet {
  id: string;
  festivalId: string;
  stageId: string;
  stageName?: string;
  date?: string;
  dayIndex?: number;
  startTime: string;
  endTime: string;
  artist?: string;
  artists?: Artist[];
  /** Billed name for the whole set, shown instead of the joined artist names. */
  displayName?: string;
  linkUrl?: string;
  /** T46: present only for 48 hours after an admin moved the set. */
  movedAt?: string;
  /** T46: present only for 48 hours after an admin moved the set. */
  movedFrom?: SetMovedFrom;
  createdAt: string;
  updatedAt: string;
}

// SINGLE-SOURCING NOTE (Phase 3): NOT aliased to api.gen.ts
// `components['schemas']['User']` (the serializePublicUser projection). This
// domain model is broader — adds `isAdmin`/`createdAt`/`updatedAt` and
// uses optional `email?`/`name?`/`emailVerified?` instead of the generated
// `string | null` fields. Kept hand-written.
export interface User {
  id: string;
  username: string;
  email?: string;
  emailVerified?: boolean;
  name?: string;
  avatarUrl?: string;
  isAdmin?: boolean;
  // Payment handles for settle-up deep links (serializePublicUser surfaces
  // these; null when unset). Used by account settings + the settlement plan.
  venmoHandle?: string | null;
  cashappCashtag?: string | null;
  paypalHandle?: string | null;
  // Opt-in public share page at /u/:username; absent/false = private.
  publicSchedule?: boolean;
  // Address awaiting email-change confirmation (from /auth/me); null/absent = none.
  pendingEmail?: string | null;
  /** From /auth/me: the organizations this user belongs to. Drives the account menu link to /manage. */
  organizations?: Array<{ id: string; name: string; role: 'owner' | 'editor' | 'viewer'; status: string; verified: boolean }>;
  /** From /auth/me: false when the server runs with the organizer platform off. Absent means unknown, so show. */
  organizerPlatform?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Profile {
  id: string;
  userId: string;
  festivalId: string;
  name?: string;
  picks: Record<string, Priority>;
  notes: Record<string, string>;
  /** setId -> reminder lead time in minutes (5|10|15|30|60). */
  reminders?: Record<string, number>;
  /** Lineup entry id -> interest mark. Private to the owner: the server sends it on the own profile only. */
  interests?: Record<string, InterestMark>;
  updatedAt: string;
  etag?: string;
}

/**
 * An "Interested" mark on an announced act. `open`: no pick was made for it yet. `converted`: the
 * server (or the guest device) made want-to-see picks on `sets`, at `at`. It reopens when none of
 * those sets exists any more.
 */
export interface InterestMark {
  state: 'open' | 'converted';
  sets?: string[];
  added?: string[];
  at?: string;
  /** The priority the act's picks get when it converts; want-to-see when absent. */
  priority?: Priority;
}

// SINGLE-SOURCING NOTE (Phase 3): NOT aliased to api.gen.ts
// `components['schemas']['CrewMember']`. The generated type requires
// `username`/`name`/`role`/avatar fields; this domain model leaves them optional
// (consumed in partial/overlap contexts). Looser optionality — kept hand-written.
export interface CrewMember {
  userId: string;
  /** Immutable @handle, serialized alongside the friendly `name` (routes/crews.ts). */
  username?: string;
  name?: string;
  avatarKey?: string | null;
  avatarVersion?: string | null;
  role?: 'owner' | 'member';
  joinedAt?: string;
}

// SINGLE-SOURCING NOTE (Phase 3): NOT aliased to api.gen.ts
// `components['schemas']['Crew']`. The generated type requires
// `createdBy`/`memberCount` (and adds `maxMembers`/`inviteExpiresAt`/`role`);
// this domain model carries `role`/`maxMembers`/`memberCount` as optional,
// omits `createdBy`, makes `festivalId?` optional, and carries the
// client-only `_optimistic` flag. Broader client model — kept hand-written.
export interface Crew {
  id: string;
  name: string;
  inviteCode?: string;
  /** Sent to every member; regenerate is owner-only. */
  inviteExpiresAt?: string | null;
  owner: string;
  /** The caller's role in this crew (the server sends it on list and detail reads). */
  role?: 'owner' | 'member';
  maxMembers?: number;
  memberCount?: number;
  festivalId?: string;
  members: CrewMember[];
  // Home base is surfaced on the serialized crew (routes/crews.ts:48-50);
  // owner-only PUT /crews/:id/home-base updates it. Optional/nullable so the
  // additions don't break existing crew consumers.
  homeBaseLocation?: string | null;
  homeBaseTime?: string | null;
  homeBaseUpdatedAt?: string | null;
  // Crew totem: a crew's rally marker (the flag/sign held up in the crowd so the
  // crew can find each other). `totem_name` is a short label (≤40 chars) and
  // `totem_emoji` a small glyph (≤16 chars). Serialized snake_case on every crew
  // read/list response, defaulting to null when unset. Optional/nullable so the
  // additions never break existing crew consumers; set via crew create/update.
  totem_name?: string | null;
  totem_emoji?: string | null;
  // M6 Crew Photo Wall (Phase 1, link-out only): a single shared-album URL
  // (e.g. Google Photos / Apple shared album) any member can set; members open
  // it to view/add photos off-platform. Festie does not host photos yet (the R2
  // upload pipeline is deferred). Optional/nullable so it never breaks existing
  // crew consumers; set via PUT /crews/:id/photo-album.
  photoAlbumUrl?: string | null;
  // Lineage (M3 "Reform crew for next festival"): the id of the crew this one
  // was reformed from, or null/absent for a normally-created crew. Surfaced by
  // routes/crews.ts so the UI can show "your crew last year". Additive/optional.
  reformedFrom?: string | null;
  /** T54: owner "Lock crew". While true the invite code joins nobody; the code itself is kept. */
  inviteLocked?: boolean;
  /** T54: Home Base "Plan B" line ("If we lose each other: ..."). Null when unset or Home Base has no location. */
  homeBasePlanB?: string | null;
  createdAt: string;
  updatedAt: string;
  /**
   * Client-only optimistic-offline flag (see CrewPoll._optimistic). Set on a
   * synthetic placeholder crew inserted while an offline `joinByCode` is queued;
   * the queue reconciler swaps it for the real crew on replay, and a fresh
   * online `loadCrews` (which replaces the whole list) drops any stragglers.
   */
  _optimistic?: boolean;
}

/**
 * Per-roster outcome of POST /crews/:id/reform — who was auto-added to the new
 * crew (already had a target-festival profile) vs who still needs to be invited
 * via the shared link. Consent-safe: members without a profile are NEVER
 * silently added.
 */
interface CrewReformOutcome {
  autoAdded: string[];
  invited: string[];
}

/** Response of POST /crews/:crewId/reform — the new crew + the roster split. */
export interface ReformCrewResponse extends Crew {
  reformedFrom: string | null;
  reform: CrewReformOutcome;
}

export interface CrewOverlap {
  setId: string;
  memberCount: number;
  members: CrewMember[];
}

/**
 * Crew poll as serialized by the backend (routes/crew-polls.ts). Fields are
 * snake_case because they come straight from Postgres. `votes` is the raw vote
 * list — count per option is derived client-side.
 */
export interface CrewPollVote {
  option: number;
  user_id: string | null;
}

/**
 * Linkage from a schedule-aware poll OPTION to the lineup set it was prefilled
 * from (M2 "Schedule-aware polls"). Sent to the server on create and stored as
 * `CrewPoll.set_refs`, so the server knows which set won when the poll closes.
 * `null` marks a free-text option with no set behind it. Each entry is
 * index-aligned with `CrewPoll.options`.
 */
export interface PollSetRef {
  setId: string;
  /** Artist/title → meeting-point label. */
  label: string;
  /** Stage name → meeting-point stageReference. */
  stageReference: string | null;
  /** Set start (ISO) → meeting-point meetAt. */
  meetAt: string | null;
}

export interface CrewPoll {
  id: string;
  crew_id: string;
  created_by: string;
  question: string;
  options: string[];
  votes: CrewPollVote[];
  closes_at: string | null;
  closed: boolean;
  created_at: string;
  /**
   * Client-only flag (NOT sent by the server). Marks an entity that was created
   * while offline and is rendering optimistically from the offline write-queue's
   * synthetic result, before its queued POST has replayed. Cleared/replaced when
   * the queued create replays (reconciliation) or on the next authoritative
   * server reload. Strict server consumers ignore it (optional).
   */
  _optimistic?: boolean;
  /**
   * Set linkage, index-aligned with `options`: `set_refs[i]` is the lineup set
   * behind option `i`, or `null` for a free-text option. The server stores it
   * (snake_case, like the column) and creates the winning set's meeting point
   * when the poll closes. Omitted or null for plain polls.
   */
  set_refs?: (PollSetRef | null)[] | null;
  /** One voter may pick several options. Absent on old rows (single-answer). */
  multi_answer?: boolean;
  /** When the poll ended (manual or timed). Null while open. */
  closed_at?: string | null;
  /** When the one allowed reminder was sent. Null if none yet. */
  nudged_at?: string | null;
}

export interface CreateCrewPollRequest {
  question: string;
  options: string[];
  closesAt?: string;
  multiAnswer?: boolean;
}

/**
 * Options for `closePoll`. The server creates the winning set's meeting point on
 * close; only the reminder runs on the client, seeded through the injected
 * `seedReminder` callback so crewStore stays decoupled from festivalDataStore.
 * Omit entirely for a plain close.
 */
export interface ClosePollOptions {
  /** Active festival id — required to seed a reminder (SaveReminderRequest). */
  festivalId?: string;
  /**
   * Seeds a set reminder for the winning option's set. Callers bind this to
   * `useFestivalStore.getState().saveReminder`. Lead time is the caller's
   * default. Errors here are swallowed (best-effort) so a reminder failure can
   * never block closing the poll or creating the meeting point.
   */
  seedReminder?: (setId: string, festivalId: string) => Promise<void> | void;
}

/**
 * Crew meeting point as serialized by the backend
 * (routes/crew-meeting-points.ts). snake_case from Postgres.
 *
 * SINGLE-SOURCING NOTE (Phase 3): NOT aliased to api.gen.ts
 * `components['schemas']['MeetingPoint']`. The generated type requires
 * `latitude`/`longitude`/`recurs_daily`/`expires_at`/`updated_at`; this domain
 * model leaves them optional (legacy list/create payloads) and carries the
 * client-only `_optimistic` flag. Looser optionality — kept hand-written.
 */
export interface CrewMeetingPoint {
  id: string;
  crew_id: string;
  created_by: string;
  label: string;
  location: string;
  type: string;
  meet_at: string | null;
  stage_reference: string | null;
  /** F4: captured GPS coords; null for legacy free-text meeting points. */
  latitude?: number | null;
  longitude?: number | null;
  /**
   * 055: when true the point repeats every festival day at `meet_at`'s
   * time-of-day ("daily 3:00 PM"). Defaults false (one-shot). Optional because
   * legacy list/create payloads predate the column. See utils/meetingTime.ts for
   * resolving the next/each concrete occurrence for display.
   */
  recurs_daily?: boolean;
  /** 055: backend also serializes expiry/update timestamps on the row. */
  expires_at?: string | null;
  updated_at?: string;
  /** Joined creator username (present on the list endpoint, not on create/update). */
  creator_name?: string;
  /** T43: user ids who tapped "I'll be there", oldest first. Absent on old servers and the past list. */
  coming?: string[];
  /** T54: the member who made the last time or place edit. Written only by the server. */
  edited_by?: string | null;
  edited_at?: string | null;
  /** T54: the values before that edit; a key is present only for the field that changed. `meetAt: null` means there was no time. */
  edit_was?: { location?: string; meetAt?: string | null } | null;
  /** T54: the editor's username; null when the editor's account is gone. */
  editor_name?: string | null;
  active: boolean;
  created_at: string;
  /** Client-only optimistic-offline flag (see CrewPoll._optimistic). */
  _optimistic?: boolean;
}

/** T43: a member's answer for one festival day. No row means no answer. */
export type CrewDayAnswer = 'going' | 'maybe' | 'no';

export interface CrewMemberDay {
  userId: string;
  dayIndex: number;
  answer: CrewDayAnswer;
}

export interface CreateCrewMeetingPointRequest {
  label: string;
  location: string;
  type?: string;
  meetAt?: string | null;
  stageReference?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  /** 055: optional daily recurrence; omitted ⇒ server defaults to false (one-shot). */
  recursDaily?: boolean;
}

export interface UpdateCrewMeetingPointRequest {
  label?: string;
  location?: string;
  type?: string;
  meetAt?: string | null;
  stageReference?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  /** 055: toggle daily recurrence on an existing point. */
  recursDaily?: boolean;
}

/**
 * Crew packing-board item (M2 logistics) as serialized by the backend
 * (routes/crew-packing.ts). snake_case from Postgres. A shared "who's bringing
 * what" checklist row: a `label`, a `claimed` flag, and `brought_by`, the
 * claimer's user id (the server sets it to the caller on claim). `packed` is
 * the claimer's own "packed" tick.
 */
export interface CrewPackingItem {
  id: string;
  crew_id: string;
  created_by: string;
  label: string;
  brought_by: string | null;
  claimed: boolean;
  /** The claimer has packed it. Absent on servers before migration 080. */
  packed?: boolean;
  created_at: string;
  /** Client-only optimistic-offline flag (see CrewPoll._optimistic). */
  _optimistic?: boolean;
}

export interface CreateCrewPackingItemRequest {
  label: string;
  broughtBy?: string | null;
  claimed?: boolean;
}

export interface UpdateCrewPackingItemRequest {
  label?: string;
  broughtBy?: string | null;
  claimed?: boolean;
  packed?: boolean;
}

/**
 * Crew carpool / ride-board offer (M2 logistics) as serialized by the backend
 * (routes/crew-rides.ts). snake_case from Postgres. A shared "who's driving"
 * board row: an optional `driver` name, `seats` count, `depart_from` origin,
 * `direction`, `depart_time` (a real instant, shown in festival time), a
 * `note`, and the `passenger_ids` who took a seat. `depart_at` is legacy free
 * text, shown only when `depart_time` is empty. Cloned from CrewPackingItem.
 */
export interface CrewRideOffer {
  id: string;
  crew_id: string;
  created_by: string;
  driver: string | null;
  seats: number | null;
  depart_from: string | null;
  depart_at: string | null;
  note: string | null;
  direction?: 'to_festival' | 'home' | null;
  /** ISO instant of departure. Absent on servers before migration 080. */
  depart_time?: string | null;
  passenger_ids?: string[];
  created_at: string;
  /** Client-only optimistic-offline flag (see CrewPoll._optimistic). */
  _optimistic?: boolean;
}

export interface CreateCrewRideOfferRequest {
  driver?: string | null;
  seats?: number | null;
  departFrom?: string | null;
  departAt?: string | null;
  note?: string | null;
  direction?: 'to_festival' | 'home' | null;
  departTime?: string | null;
}

export interface UpdateCrewRideOfferRequest {
  driver?: string | null;
  seats?: number | null;
  departFrom?: string | null;
  departAt?: string | null;
  note?: string | null;
  direction?: 'to_festival' | 'home' | null;
  departTime?: string | null;
}

/** Must match the `crewStatusSchema` enum in lib/schemas.ts. */
export type CrewStatusKey = 'on-my-way' | 'here' | 'delayed' | 'at-camp' | 'at-stage' | 'break' | 'lost';

/**
 * Crew member status (M5) as serialized by the backend (routes/crew-status.ts).
 * snake_case from Postgres.
 *
 * CARDINAL RULE: this is a LAST-SYNCED degraded-sync snapshot, NOT live GPS. The
 * member set it (often offline) and it delivered on the next signal blip. ALWAYS
 * render `updated_at` as honest staleness ("as of N ago" via formatStaleness) —
 * never imply real-time.
 *
 * - `status`: a `CrewStatusKey` or null (null = cleared). `at-stage` keeps the
 *   stage name in `note`.
 * - `target_meeting_point_id`: free TEXT ref to a crew_meeting_points row (the
 *   ETA target); may dangle if the point was removed → renders without a target.
 * - `eta_minutes`: the member's own estimate (or geo-computed when the target
 *   point has coords + the device shared a position), null when unknown.
 */
export interface CrewMemberStatus {
  crew_id: string;
  user_id: string;
  status: CrewStatusKey | null;
  target_meeting_point_id: string | null;
  eta_minutes: number | null;
  note: string | null;
  /**
   * 055: last-known OFFLINE presence breadcrumb (DOUBLE PRECISION) — NOT live
   * GPS. Null when the member never captured a fix. Render with HONEST staleness
   * derived from `location_captured_at` ("last seen near X, as of N ago"), never
   * "live". `location_captured_at` is when the device stamped the fix (offline),
   * distinct from `updated_at` (when the row last synced).
   */
  latitude?: number | null;
  longitude?: number | null;
  location_captured_at?: string | null;
  updated_at: string;
  // Joined member display fields (from the users table in listByCrew).
  username?: string;
  name?: string | null;
  avatar_key?: string | null;
  avatar_version?: string | null;
  /** Client-only optimistic-offline flag (see CrewPoll._optimistic). */
  _optimistic?: boolean;
}

/**
 * The PUT /crews/:id/status body the member sends to set THEIR OWN status. All
 * fields optional; an empty `status` (null) clears it.
 */
export interface UpdateCrewMemberStatusRequest {
  status?: CrewStatusKey | null;
  targetMeetingPointId?: string | null;
  etaMinutes?: number | null;
  note?: string | null;
  /** ISO time the status was set on the device; the server clamps it to the last 24 h. */
  capturedAt?: string;
  /**
   * 055: optional last-known OFFLINE breadcrumb to persist with this status.
   * OMIT entirely to leave the prior breadcrumb untouched (server COALESCEs).
   * When `capturedAt` is omitted the server stamps `location_captured_at = now()`.
   * NOT live GPS — captured (often offline) and delivered on the next signal blip.
   */
  position?: { lat: number; lng: number; capturedAt?: string } | null;
}

/**
 * Crew expense as serialized by the backend (routes/crew-expenses.ts).
 * snake_case from Postgres. `amount` arrives as a numeric string from pg, so
 * consumers must Number() it.
 */
export interface CrewExpense {
  id: string;
  crew_id: string;
  paid_by: string;
  paid_by_name: string;
  description: string;
  amount: string | number;
  split_with: string[];
  category: string;
  /**
   * Budget = planned expenses. A planned row is a forecast/anticipated cost and
   * is EXCLUDED from the balance ledger + settle-up (server getBalances filters
   * planned=false). Absent/false on legacy rows means an actual expense.
   */
  planned?: boolean;
  created_at: string;
  /** Uneven split in integer cents by user id. Null/absent = equal split. */
  split_amounts?: Record<string, number> | null;
  /** Who added the row; can differ from `paid_by`. Null on rows before migration 079. */
  created_by?: string | null;
  updated_by?: string | null;
  updated_at?: string | null;
  /** Payment rows only: the payee confirmed it arrived. */
  confirmed_at?: string | null;
  /** Payment rows only: the payee said it has not arrived. */
  disputed_at?: string | null;
  /** Client-only optimistic-offline flag (see CrewPoll._optimistic). */
  _optimistic?: boolean;
}

export interface CrewExpenseBalance {
  userId: string;
  username: string;
  balance: number;
}

export interface CreateCrewExpenseRequest {
  description: string;
  amount: number;
  splitWith: string[];
  category: string;
  /** Mark as a planned/budget row (forecast-only, excluded from settle-up). */
  planned?: boolean;
  /** The member who paid. The server defaults it to the caller. */
  paidBy?: string;
  /** Uneven split in integer cents. Same people as `splitWith`, summing to `amount`. */
  shares?: { userId: string; cents: number }[];
}

/** PUT is a full replacement, so the edit body is the create body. */
export type UpdateCrewExpenseRequest = CreateCrewExpenseRequest;

export interface SettleCrewExpenseRequest {
  toUserId: string;
  amount: number;
}

/** Payee payment handles attached to a settlement row (null when unset). */
interface SettlementPayeeHandles {
  venmo: string | null;
  cashapp: string | null;
  paypal: string | null;
}

/**
 * One netted transfer in the simplified settlement plan: `from` pays `to`.
 * Amount carried as both integer cents (ledger source of truth) and dollars.
 */
export interface CrewSettlement {
  fromUserId: string;
  fromName: string;
  toUserId: string;
  toName: string;
  amountCents: number;
  amount: number;
  payeeHandles: SettlementPayeeHandles;
}

/** Response of GET /crews/:crewId/expenses/settlement-plan. */
export interface CrewSettlementPlan {
  balances: CrewExpenseBalance[];
  settlements: CrewSettlement[];
  /** The crew's currency label (ISO 4217). Absent on old servers: treat as USD. */
  currency?: string;
  /** People who left with an open balance, which leaving forgave. Absent when there are none. */
  left?: CrewExpenseBalance[];
}

/**
 * Crew activity-log entry (routes/crew-activity.ts). snake_case from Postgres.
 * `type` is a free-form event string ('member-joined', 'expense-added', …).
 */
export interface CrewActivityEntry {
  id: string;
  crew_id: string;
  user_id: string;
  username: string;
  type: string;
  detail: string | null;
  created_at: string;
}

/**
 * Live Location + SOS (EPHEMERAL — never persisted client- or server-side).
 *
 * A peer's last-known position as held in the non-persisted liveLocationStore.
 * `serverAt` is the server's receive timestamp — the UI renders honest
 * "live · N ago" staleness from it (via formatStaleness) and NEVER implies a
 * pinpoint real-time fix. GPS in festival crowds can be tens of metres off, so
 * `accuracy` (metres) should surface as a radius, not a dot.
 */
export interface PeerLocation {
  crewId: string;
  userId: string;
  username: string;
  lat: number;
  lng: number;
  accuracy?: number;
  /** Phase 4C: GPS course/heading (deg clockwise from north) → direction-of-travel arrow. */
  heading?: number;
  speed?: number;
  /**
   * Phase 4C: sharer battery % (0–100). OPTIONAL — only populated once a native
   * build adds expo-battery (mobile) or the Battery API is available (web); until
   * then it is undefined and the popup simply omits the battery chip.
   */
  battery?: number;
  /**
   * Peer low-power flag (#5): the sharer's device is in battery-saver / low-power
   * mode. OPTIONAL — only populated when the native build reads it (expo-battery);
   * absent → the popup omits the low-power cue. Surfaced next to the battery chip.
   */
  lowPower?: boolean;
  /** Phase 4C: ISO expiry of the sharer's time-boxed share ("sharing ends in Nm"). */
  expiresAt?: string;
  /** ISO timestamp the client stamped at GPS fix time. */
  capturedAt: string;
  /** ISO timestamp the server received/relayed the fix (authoritative for staleness). */
  serverAt: string;
}

/**
 * An active SOS for the current crew, held in the liveLocationStore. The single
 * coordinate is the one intentional durable location datum (see crew_activity);
 * everything else about live location is ephemeral.
 */
export interface SosViewer {
  userId: string;
  username: string;
}

export interface SosEntry {
  crewId: string;
  userId: string;
  username: string;
  message?: string;
  position?: {
    lat: number;
    lng: number;
    accuracy?: number;
    capturedAt: string;
  };
  activityId?: string;
  raisedAt: string;
  /** Crew members who have seen this SOS. */
  seenBy?: SosViewer[];
}

export interface NotificationPrefs {
  userId: string;
  emailNotifications: boolean;
  pushNotifications: boolean;
  scheduleAlerts: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OnlineUser {
  id: string;
  name?: string;
  avatar?: string;
  status: 'online' | 'away' | 'offline';
  lastSeen?: string;
}

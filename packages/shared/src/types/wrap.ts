interface WrapStats {
  totalRated: number;
  avgRating: number | null;
  stagesVisited: number;
  daysAttended: number;
  totalHours: number;
}

export interface WrapRatedSet {
  setId: string;
  rating: number;
  note: string | null;
  artist: string | null;
  stageId: string | null;
  stageName: string | null;
  dayIndex: number | null;
  startTime: string | null;
  endTime: string | null;
}

export interface WrapPlannedSet {
  setId: string;
  artist: string | null;
  stageId: string | null;
  stageName: string | null;
  dayIndex: number | null;
  startTime: string | null;
  endTime: string | null;
  priority: 'must' | 'want-to-see' | 'maybe';
  rating: number | null;
  note: string | null;
  /** Other members of `crew` who picked this set; null when the requester has no crew. */
  crewAlso: number | null;
  /** Saw it (true), skipped (false), or not marked (null). */
  caught: boolean | null;
}

/** A set the user marked caught but did not pick (their own marks only). */
export interface WrapCaughtSet {
  setId: string;
  artist: string | null;
  stageId: string | null;
  stageName: string | null;
  dayIndex: number | null;
  startTime: string | null;
  endTime: string | null;
  rating: number | null;
  note: string | null;
  /** Always true from the server; the client sets null after Remove. */
  caught: boolean | null;
}

export interface WrapFestival {
  id: string;
  name: string;
  timeZone: string | null;
  days: Array<{ date: string; label: string | null }>;
}

interface WrapCrew {
  id: string;
  name: string;
  memberCount: number;
  photoAlbumUrl: string | null;
}

export interface WrapResponse {
  stats: WrapStats;
  topSets: WrapRatedSet[];
  allRatings: WrapRatedSet[];
  festival: WrapFestival;
  planned: WrapPlannedSet[];
  /** Absent from servers that predate T53. */
  caughtExtra?: WrapCaughtSet[];
  crew: WrapCrew | null;
}

/** One strip of cloth on the share picture. It stands for one thing: a day, the hardest call or a short list. */
export interface WrapFold {
  title?: string;
  /** At the end of the title: "7 sets", "15 min clash". */
  note?: string;
  rows: Array<{ name: string; line?: string; end?: string; rating?: number; must?: boolean }>;
}

export interface WrapCard {
  kind: 'plan' | 'top' | 'clash' | 'crew' | 'memory' | 'summary';
  kicker: string;
  headline: string;
  sub?: string;
  /** The one big typographic object on the share poster: a short value (at most 4 characters) and its label. */
  dominant?: { value: string; label: string };
  rows?: Array<{ primary: string; secondary?: string | null; rating?: number | null; badge?: string; time?: string; stageColor?: string }>;
  quote?: { text: string; by: string };
  stats?: Array<{ label: string; value: string }>;
  /** What stands under the big answer of the share picture. Empty when there is nothing to add. */
  folds?: WrapFold[];
  /** Whose card it is, when it is not your own festival: the crew's name. */
  owner?: string;
  /** The share picture leads with these words instead of `dominant`. */
  lead?: { name: string; label: string };
  /** Stage and day of the remembered set. */
  place?: string;
}

/** Server shape from GET /ratings/lifetime (cross-festival history). */
interface LifetimeTotals {
  totalRated: number;
  avgRating: number | null;
  festivalsAttended: number;
  stagesVisited: number;
  daysAttended: number;
  totalHours: number | null;
}

interface LifetimeFestivalRow {
  festivalId: string;
  festivalName: string | null;
  startDate: string | null;
  endDate: string | null;
  totalRated: number;
  avgRating: number | null;
  stagesVisited: number;
  daysAttended: number;
  totalHours: number | null;
}

interface LifetimeTopArtist {
  artist: string;
  timesRated: number;
  bestRating: number;
  avgRating: number | null;
}

export interface LifetimeResponse {
  totals: LifetimeTotals;
  byFestival: LifetimeFestivalRow[];
  topArtists: LifetimeTopArtist[];
  /** Absent on an older server. */
  seenMost?: { artist: string; festivals: number }[];
}

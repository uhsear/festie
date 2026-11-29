/** Shared types for the crew wrap poster, consumed by both web and mobile
 *  CrewWrapPoster components. Server shape from
 *  GET /ratings/crew-wrap/:crewId/:festivalId (the `wrap` field). */

export interface CrewWrapOverlapPair {
  aUserId: string;
  aName: string;
  bUserId: string;
  bName: string;
  shared: number;
  sharedSets: string[];
}

export interface CrewWrapSeenTogether {
  setId: string;
  artist: string | null;
  count: number;
}

/** One crew award: a member, the kind, and the count behind it. Words come from crewAwardLabel. */
export interface CrewWrapAward {
  userId: string;
  name: string;
  kind: string;
  count: number;
}

export interface CrewWrapMemberSummary {
  userId: string;
  name: string;
  topSets: { setId: string; artist: string | null; rating: number }[];
}

/**
 * Full crew-wrap payload from GET /ratings/crew-wrap/:crewId/:festivalId (the
 * `wrap` field). Single source consumed by BOTH the web and mobile
 * CrewWrapPoster components (previously declared identically in each).
 */
export interface CrewWrapData {
  crewId: string;
  festivalId: string;
  memberCount: number;
  members: { userId: string; name: string }[];
  topOverlap: CrewWrapOverlapPair | null;
  overlapMatrix: CrewWrapOverlapPair[];
  setsSeenTogether: CrewWrapSeenTogether[];
  totalSplit: number;
  biggestSpender: { userId: string; name: string; amount: number } | null;
  perMember: CrewWrapMemberSummary[];
  /** Absent on an old server: treat as none. */
  awards?: CrewWrapAward[];
  /** The crew's currency label (ISO 4217). Absent on old servers: treat as USD. */
  currency?: string;
}

/** Response envelope of GET /ratings/crew-wrap/:crewId/:festivalId. */
export interface CrewWrapResponse {
  wrap: CrewWrapData;
}

import { api } from './api';

// The admin artist review queue (routes/artists.ts, /admin/artists/review): researched link, merge and rename
// proposals that an admin approves one by one.

type ArtistReviewKind = 'link' | 'merge' | 'rename';

/** Kind wording, shared by web and mobile. */
export const ARTIST_REVIEW_KIND_LABEL: Record<ArtistReviewKind, string> = { link: 'Link', merge: 'Merge', rename: 'Rename' };
type ArtistReviewStatus = 'pending' | 'approved' | 'rejected';
type ArtistReviewConfidence = 'high' | 'medium' | 'low';

export interface ArtistReviewCandidate {
  /** An open.spotify.com artist link, or empty (a rename has none). */
  spotifyUrl: string;
  otherUrls: string[];
  confidence: ArtistReviewConfidence;
  /** Plain text. Render it as text, never as markup. */
  evidence: string;
}

export interface ArtistReviewItem {
  id: string;
  kind: ArtistReviewKind;
  artistName: string;
  festival: string;
  artistIds: string[];
  candidates: ArtistReviewCandidate[];
  proposed: { from: string; to: string };
  note: string;
  status: ArtistReviewStatus;
  chosenUrl: string | null;
  decisionNote: string | null;
  createdAt: string;
  decidedAt: string | null;
  /** A pending merge only: the festivals that list either artist. Send it back as acceptedFestivals. */
  festivalCount: number | null;
  /** A pending merge only: who is merged into whom. Send merge.survivorId back as expectedSurvivorId. */
  merge: { loserId: string; loserName: string; survivorId: string; survivorName: string } | null;
  /** A pending link or rename only: the artist as it is now. */
  current: { name: string; spotifyUrl: string | null } | null;
}

interface ArtistReviewPage {
  items: ArtistReviewItem[];
  total: number;
}

const enc = encodeURIComponent;

export const fetchArtistReview = (status: ArtistReviewStatus | 'all' = 'pending', limit = 50, offset = 0) =>
  api.get<ArtistReviewPage>(`/admin/artists/review?status=${status}&limit=${limit}&offset=${offset}`);

export const importArtistReview = (batch: unknown) =>
  api.post<{ added: number; refined: number; skipped: number; total: number }>('/admin/artists/review/import', batch);

/** A link item sends the chosen candidate or a typed link. A merge also sends acceptedFestivals and expectedSurvivorId, and needs a recent re-auth. */
export const approveArtistReview = (
  id: string,
  body: { candidateIndex?: number; url?: string; acceptedFestivals?: number; expectedSurvivorId?: string } = {},
) =>
  api.post<{ status: 'approved'; artistId: string; festivalsUpdated: number }>(`/admin/artists/review/${enc(id)}/approve`, body);

export const rejectArtistReview = (id: string, note?: string) =>
  api.post<{ status: 'rejected' }>(`/admin/artists/review/${enc(id)}/reject`, note ? { note } : {});

/** The approve body for an item: the chosen candidate or typed link, and for a merge the counts the server checks. */
export function artistReviewApproveBody(item: ArtistReviewItem, pick: { candidateIndex: number; url?: string }) {
  return {
    ...(item.candidates[pick.candidateIndex] ? { candidateIndex: pick.candidateIndex } : {}),
    ...(pick.url ? { url: pick.url } : {}),
    ...(item.kind === 'merge'
      ? { acceptedFestivals: item.festivalCount ?? 0, ...(item.merge ? { expectedSurvivorId: item.merge.survivorId } : {}) }
      : {}),
  };
}

/** Reads the text of a batch file. The server checks every field; this only catches a bad paste early. */
export function parseArtistReviewBatch(text: string): { ok: true; batch: unknown; count: number } | { ok: false; message: string } {
  let batch: unknown;
  try {
    batch = JSON.parse(text);
  } catch {
    return { ok: false, message: 'That is not valid JSON. Paste the whole file.' };
  }
  const items = (batch as { items?: unknown } | null)?.items;
  if (!Array.isArray(items) || items.length === 0) return { ok: false, message: 'The batch needs an "items" list with at least one item.' };
  return { ok: true, batch, count: items.length };
}

/**
 * The server names a bad batch field as "items.0.kind: <reason>". Say which item and field it is, counting
 * items from 1 as a person reads the file. Returns null for any other message.
 */
export function describeBatchIssue(message: string): string | null {
  const match = /^items\.(\d+)(?:\.([\w.]+))?: (.+)$/.exec(message);
  if (!match) return null;
  const [, index, field, reason] = match;
  return `Item ${Number(index) + 1}${field ? `, field "${field}"` : ''}: ${reason}`;
}

/** True when the festival is archived: kept for good, read-only. Absent or null `archivedAt` (an old server too) means active. */
export function isFestivalArchived(festival: { archivedAt?: string | null } | null | undefined): boolean {
  return !!festival?.archivedAt;
}

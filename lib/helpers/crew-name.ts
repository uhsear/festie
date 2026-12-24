/**
 * The one name a crew sees for a member: the display name, else the username. Crew payloads keep their
 * field called `username`, because installed apps print it. Public pages, reports and admin keep the username.
 */
export const crewNameSql = (alias: string) => `COALESCE(NULLIF(${alias}.display_name, ''), ${alias}.username)`;

export function crewNameOf(
  user: { displayName?: string | null; username?: string | null } | null | undefined,
  fallback = 'A crewmate',
): string {
  return user?.displayName || user?.username || fallback;
}

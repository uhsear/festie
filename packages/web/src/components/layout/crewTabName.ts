/**
 * Accessible name of a Crew tab that carries a badge. Names the badge text the user sees (the
 * capped "9+", not the raw count), so the name starts with the visible label and contains all of
 * it (WCAG 2.5.3 Label in Name). `label` is crewTabBadge's: null for no badge, '' for a dot.
 */
export function crewTabName(tabLabel: string, badgeLabel: string | null): string {
  if (badgeLabel === null) return tabLabel;
  return badgeLabel === '' ? `${tabLabel}, needs attention` : `${tabLabel}, ${badgeLabel} new`;
}

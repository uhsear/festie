// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/** Spoken name for each 8-point heading that `buildPursuit` returns. */
const CARDINAL_WORDS: Record<string, string> = {
  N: 'north',
  NE: 'north-east',
  E: 'east',
  SE: 'south-east',
  S: 'south',
  SW: 'south-west',
  W: 'west',
  NW: 'north-west',
};

// One phrase per 45 degree sector, clockwise from the top of the phone.
const RELATIVE_PHRASES = [
  'Straight ahead',
  'Ahead and to your right',
  'To your right',
  'Behind you, to the right',
  'Behind you',
  'Behind you, to the left',
  'To your left',
  'Ahead and to your left',
];

/**
 * Text for the compass arrow, so a screen reader user gets the direction the
 * dial shows. `arrowAngle` is degrees clockwise from the top of the phone.
 * Returns '' without a usable angle, so the caller can show nothing.
 */
export function describeDirection(arrowAngle: number, compass: string | null): string {
  if (!Number.isFinite(arrowAngle)) return '';
  const sector = Math.round((((arrowAngle % 360) + 360) % 360) / 45) % 8;
  const relative = RELATIVE_PHRASES[sector] ?? RELATIVE_PHRASES[0]!;
  const cardinal = compass ? CARDINAL_WORDS[compass] : undefined;
  return cardinal ? `${relative}, ${cardinal}` : relative;
}

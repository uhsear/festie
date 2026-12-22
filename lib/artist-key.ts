// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * The artist identity key (artists.name_key) and the name a set shows.
 * Only the server computes keys. The key uses the one fold core in lib/lineup.ts and, unlike
 * lineupNameKey, keeps a leading "the": "The Chainsmokers" and "Chainsmokers" are two artists.
 * The key depends on the Node ICU and Unicode version. A change to the fold, or a Node upgrade that
 * changes the output, needs a deliberate key rebuild. tests/artist-key.test.ts pins the output.
 * The key never splits B2B strings: split on the festival separator and " b2b " first.
 */

import { foldNameCore } from './lineup';

// The name a set shows. It honours displayName and a flat artist that differs from the joined artist
// names. The backend artistDisplayName in lib/schemas.ts only joins names: use it to compare a typed
// name with the joined artists, and use this function to show a name.
export { artistDisplayName as shownSetName } from '../packages/shared/src/utils/format';

export function artistNameKey(name: string): string {
  return foldNameCore(name);
}

const SET_TAG = /\s*\((?:[^()]*\bset|live)\)\s*$/i;

/**
 * Removes one trailing set tag such as "(Sunset Set)", "(DJ Set)" or "(Live)": it names the
 * appearance, not the artist. Other parentheses, such as "(UK)" or "(A b2b B)", stay.
 * A name that is only a tag stays as it is.
 */
export function stripSetTag(name: string): string {
  return name.replace(SET_TAG, '').trim() || name;
}

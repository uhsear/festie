// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

// App Store guideline 1.2: refuse slurs and strong profanity in names other users see.
// shortcut: short English-only list matched as whole words, extend it when moderation reports show gaps.
const BLOCKED_WORDS = new Set([
  'fuck', 'fucker', 'fucking', 'motherfucker', 'shit', 'shitty', 'bitch', 'cunt', 'whore', 'slut', 'asshole',
  'nigger', 'nigga', 'faggot', 'fag', 'retard', 'retarded', 'kike', 'spic', 'chink', 'tranny',
]);

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's' };
const fold = (s: string) => s.replace(/[01345@$7]/g, (c) => LEET[c] ?? c);
// NFKC folds full-width and compatibility forms; NFD then lets us drop accents ("fück" -> "fuck").
const normalise = (s: string) => s.normalize('NFKC').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export const blockedNameMsg = "Pick a different name: this one contains a word we don't allow.";

/** True when a name has a blocked word as a whole word, after Unicode normalisation, leetspeak folding and punctuation collapse. */
export function hasBlockedWord(name: string): boolean {
  const tokens = normalise(name).split(/[^\p{L}\p{N}@$]+/u).filter(Boolean);
  // "f.u.c.k" splits into single letters, so join each run of them back into one word.
  const candidates = [...tokens];
  let run = '';
  for (const t of [...tokens, '']) {
    if (t.length === 1) run += t;
    else {
      if (run.length > 1) candidates.push(run);
      run = '';
    }
  }
  return candidates.some((w) => BLOCKED_WORDS.has(fold(w)) || BLOCKED_WORDS.has(fold(w.replace(/\d+$/, ''))));
}

export const isAllowedName = (name: string) => !hasBlockedWord(name);

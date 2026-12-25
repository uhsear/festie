import { describe, expect, it } from 'vitest';
import { DISCORD_CONSENT_VERSION, DISCORD_COPY } from './discordCopy';
import { DISCORD_MOBILE_COPY } from './discordMobileCopy';
import { PROVIDER_COPY } from './providerCopy';

// Fails when the consent wording changes without a new DISCORD_CONSENT_VERSION. Update the version and the hash together.
const CONSENT_TEXT_HASH = '8a82e794';

/** 32-bit FNV-1a: enough to notice an edit, and it needs no Node module. */
function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
}

describe('one list of words for web and mobile', () => {
  it('mobile shows the consent, the role notice and the sharing words of discordCopy.ts', () => {
    expect(DISCORD_MOBILE_COPY).toMatchObject({
      consentTitle: DISCORD_COPY.consentTitle,
      consentBody: DISCORD_COPY.consentBody,
      roleNotice: DISCORD_COPY.roleNotice,
      consentAllow: DISCORD_COPY.allow,
      consentDeny: DISCORD_COPY.deny,
      sharingTitle: DISCORD_COPY.shareRowLabel,
      sharingHelp: DISCORD_COPY.shareRowHelp,
      sharingShort: DISCORD_COPY.shareRowShort,
      sharingFailed: DISCORD_COPY.shareSaveFailed,
      sharingLoadFailed: DISCORD_COPY.shareLoadFailed,
      failed: DISCORD_COPY.signInFailed,
    });
  });

  it('the title and line of a page say the sentence of the toast', () => {
    const plain = (title: string) => title.replace('sign-\u2060in', 'sign-in');
    expect(DISCORD_COPY.signInFailed.startsWith(`${plain(DISCORD_COPY.failedTitle)}. `)).toBe(true);
    expect(`${plain(PROVIDER_COPY.loadFailedTitle)}. ${PROVIDER_COPY.loadFailedLine}`).toBe(PROVIDER_COPY.loadFailed);
  });
});

describe('DISCORD_CONSENT_VERSION', () => {
  it('names the consent text: change the version with the wording', () => {
    const text = [DISCORD_COPY.consentTitle, DISCORD_COPY.consentBody, DISCORD_COPY.roleNotice, DISCORD_COPY.allow, DISCORD_COPY.deny].join('\n');
    expect({ version: DISCORD_CONSENT_VERSION, hash: fnv1a(text) }).toEqual({
      version: '2026-12-18',
      hash: CONSENT_TEXT_HASH,
    });
  });

  it('is short and shaped like a date', () => {
    expect(DISCORD_CONSENT_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('keeps the settings help and the consent body as one wording', () => {
    expect(DISCORD_COPY.shareRowHelp).toBe(DISCORD_COPY.consentBody);
  });
});

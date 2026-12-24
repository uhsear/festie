import { describe, expect, it } from 'vitest';
import { wrapShareLink } from './sharePoster';

describe('wrapShareLink', () => {
  it('builds the festival page link tagged share-wrap', () => {
    expect(wrapShareLink('edc-orlando-2026', 'EDC Orlando')).toEqual({
      text: 'EDC Orlando lineup and set times on Festie',
      url: `${window.location.origin}/f/edc-orlando-2026?ref=share-wrap`,
    });
  });

  it('returns undefined without a slug', () => {
    expect(wrapShareLink(null, 'Draft')).toBeUndefined();
    expect(wrapShareLink(undefined, 'Draft')).toBeUndefined();
  });
});

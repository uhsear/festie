// Source-level guards: privacy policy URLs and emails render as tappable link runs.
import { read } from './read-source';

describe('privacy screen links (source-level guards)', () => {
  const src = read('app/privacy.tsx');

  it('renders paragraphs and bullets through LinkedText', () => {
    expect(src.match(/<LinkedText text=/g)?.length).toBe(3);
  });

  it('marks link runs as links and reuses the shared openers', () => {
    expect(src).toContain('accessibilityRole="link"');
    expect(src).toContain('openPage(own[1]');
    expect(src).toContain('alertLinkFailed(url)');
    expect(src).toContain('openEmail(label)');
  });

  it('keeps trailing punctuation out of the link', () => {
    const m = /const LINK_RUN = (\/.*\/g);/.exec(src);
    const re = new RegExp(m![1]!.slice(1, m![1]!.lastIndexOf('/')), 'g');
    const found = [
      ...'See https://ico.org.uk). Or https://festie.us/account. Mail security@festie.us.'.matchAll(re),
    ].map((x) => x[0]);
    expect(found).toEqual(['https://ico.org.uk', 'https://festie.us/account', 'security@festie.us']);
  });
});

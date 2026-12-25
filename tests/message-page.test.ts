import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { iconCss, iconHtml, pictureHtml } from '../lib/brand-html';
import { headRowCss, headRowHtml, LEGAL_LINKS_HTML, messagePage } from '../lib/helpers/public-page';
import { PAGE_THEME_SCRIPT } from '../lib/page-theme-script';

const page = (more: Partial<Parameters<typeof messagePage>[0]> = {}) =>
  messagePage({ title: 'Festival not found', line: 'The link may be wrong.', button: { label: 'Open Festie', href: '/' }, ...more });
const body = (html: string) => html.slice(html.indexOf('<body>'));

describe('messagePage', () => {
  it('shows the name, one title, one line, one filled button and the legal row, in that order', () => {
    const html = body(page());
    const order = ['ds-brand-name', '<h1>Festival not found</h1>', '<p>The link may be wrong.</p>', '<a class="ds-cta" href="/">Open Festie</a>', 'class="ds-links"'];
    const places = order.map((part) => html.indexOf(part));
    assert.ok(places.every((place) => place > 0), places.join());
    assert.deepEqual(places, [...places].sort((a, b) => a - b));
    assert.equal(html.match(/<h1/g)?.length, 1);
    assert.equal(html.match(/class="ds-cta/g)?.length, 1);
    assert.ok(html.includes(LEGAL_LINKS_HTML));
    const links = [...LEGAL_LINKS_HTML.matchAll(/<a href="([^"]+)">([^<]+)</g)].map((m) => `${m[2]} ${m[1]}`);
    assert.deepEqual(links, ['Privacy /privacy.html', 'Terms /terms.html', 'Support /support.html', 'DMCA /dmca.html', 'Security /security-whitepaper.html']);
  });

  it('escapes every text and address, because a name of a crew or festival can stand in them', () => {
    const evil = '"><script>x</script>';
    const html = page({ title: evil, line: evil, help: evil, button: { label: evil, href: evil }, second: { label: evil, href: evil } });
    assert.equal(html.toLowerCase().split('<script').length - 1, 1, 'only the theme script');
    assert.ok(html.includes(`<script>${PAGE_THEME_SCRIPT}</script>`));
    assert.ok(!page({ button: { label: evil, action: evil } }).includes('<script>x'));
  });

  it('sends a form with a button in place of a link, with the outline button beside it', () => {
    const html = page({ button: { label: 'Turn them off', action: '/off?token=a&from=page' }, second: { label: 'Keep them', href: '/account' } });
    assert.ok(html.includes('<form method="post" action="/off?token=a&amp;from=page"><button class="ds-cta" type="submit">Turn them off</button></form>'));
    assert.ok(html.includes('<a class="ds-cta ds-cta-outline" href="/account">Keep them</a>'));
  });

  it('draws a picture only when the page names one, with its amber only where it needs it', () => {
    assert.doesNotMatch(body(page()), /class="ds-picture"/);
    assert.ok(page({ picture: 'done' }).includes(pictureHtml('done')));
    assert.doesNotMatch(page({ picture: 'done' }), /--ds-warning/);
    assert.match(page({ picture: 'offline' }), /--ds-warning: #/);
  });

  it('makes a mail link of the support address in the help line', () => {
    const html = page({ help: 'If it keeps happening, email support@festie.us.' });
    assert.ok(html.includes('<p class="help">If it keeps happening, email <a href="mailto:support@festie.us">support@festie.us</a>.</p>'));
  });

  it('stays out of search and names the tab after the title', () => {
    assert.match(page(), /<title>Festival not found · Festie<\/title>/);
    assert.match(page({ pageTitle: 'Offline' }), /<title>Offline · Festie<\/title>/);
    assert.match(page(), /<meta name="robots" content="noindex">/);
  });
});

describe('head row', () => {
  it('shows "Open in app" as a quiet pill only when the page has an app address, and hides it only by pointer', () => {
    assert.doesNotMatch(headRowHtml(), /Open in app/);
    assert.ok(headRowHtml('festie://f/x?a=1&b=2').includes('<a class="ds-cta ds-cta-quiet ds-open-app" href="festie://f/x?a=1&amp;b=2">Open in app</a>'));
    assert.match(headRowCss, /@media \(hover: hover\) and \(pointer: fine\) \{ \.ds-head \.ds-open-app \{ display: none; \} \}/);
    assert.equal(headRowCss.match(/display: none/g)?.length, 1);
  });
});

describe('iconHtml', () => {
  it('draws the line cut and the solid cut in the current colour, hidden from screen readers', () => {
    assert.match(iconHtml('must'), /^<svg class="ds-icon" aria-hidden="true" [^>]*fill="none"[^>]*stroke="currentColor" stroke-width="1\.75"/);
    assert.match(iconHtml('must', true), /^<svg [^>]*fill="currentColor"/);
    assert.match(iconHtml('clash', true), /<path fill="none" stroke-width="3" d="/, 'a part with its own stroke is never filled');
    assert.match(iconCss, /^\.ds-icon \{ flex: none; width: 1rem; height: 1rem; \}/);
  });
});

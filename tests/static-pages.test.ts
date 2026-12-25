import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import { buildAll, buildLegalCss, INLINE_LEGAL_PAGES } from '../scripts/build-legal-css';
import { brandSvg, pictureHtml } from '../lib/brand-html';
import { PAGE_THEME_CSP_HASH, PAGE_THEME_SCRIPT } from '../lib/page-theme-script';
import { headSnippet } from '../lib/design-css';
import { LEGAL_PAGES } from '../lib/legal-pages';
import { colors } from '../packages/shared/src/tokens/colors';
import { colorsDaylight } from '../packages/shared/src/tokens/colorsDaylight';
import { contrastRatioRgb, parseHex } from '../packages/shared/src/utils/contrast';

const PUBLIC_DIR = path.join(import.meta.dirname, '..', 'public');
const read = (file: string) => fs.readFileSync(path.join(PUBLIC_DIR, file), 'utf8');
const STATIC_PAGES = [...LEGAL_PAGES, 'offline.html', 'export-template.html'];
const RETIRED = [/a8d8ea/i, /00e5a0/i, /1a1a2e/i, /syncopate/i];
const ratio = (a: string, b: string) => contrastRatioRgb(parseHex(a)!, parseHex(b)!);

describe('generated static page parts', () => {
  it('lib/legal-pages.ts lists every legal page under public/', () => {
    const others = ['index.html', 'offline.html', 'export-template.html'];
    const pages = fs.readdirSync(PUBLIC_DIR).filter((file) => file.endsWith('.html') && !others.includes(file));
    assert.deepEqual([...LEGAL_PAGES].sort(), pages.sort());
  });

  for (const [file, expected] of Object.entries(buildAll(read))) {
    it(`${file} matches lib/design-css.ts (run: node --import tsx/esm scripts/build-legal-css.ts)`, () => {
      assert.equal(read(file), expected);
    });
  }
});

describe('static page design', () => {
  for (const file of STATIC_PAGES) {
    it(`${file} carries the head snippet and no retired colour or face`, () => {
      const html = read(file);
      // The export is dark-only, so it drops the light browser-bar colour.
      const lines = headSnippet.split('\n').filter((l) => file !== 'export-template.html' || !/theme-color.*light/.test(l));
      for (const line of lines) assert.ok(html.includes(line), `${file} is missing: ${line}`);
      for (const pattern of RETIRED) assert.doesNotMatch(html, pattern);
    });
  }

  for (const file of LEGAL_PAGES) {
    const inline = INLINE_LEGAL_PAGES.includes(file);
    it(`${file} takes all styling from ${inline ? 'one inline style generated from legal.css' : '/legal.css'}`, () => {
      const html = read(file);
      if (inline) {
        assert.doesNotMatch(html, /rel="stylesheet"/);
        assert.equal((html.match(/<style>/g) || []).length, 1);
        assert.ok(html.includes(buildLegalCss().replace(/^[^\n]*\n/, '')), 'inline css is legal.css without its header');
        assert.match(html, /<link rel="preload" as="font" type="font\/woff2" href="\/fonts\/space-grotesk\/space-grotesk-latin\.woff2" crossorigin>/);
      } else {
        assert.match(html, /<link rel="stylesheet" href="\/legal\.css">/);
        assert.doesNotMatch(html, /<style/);
        assert.doesNotMatch(html, /rel="preload"/);
      }
      assert.match(html, /<a class="ds-lockup" href="\/"><!-- design-mark:begin -->\n<svg[^>]*aria-label="Festie"/);
      assert.doesNotMatch(html, /<img|<picture/);
    });
  }

  it('legal.css has no retired colour, no gradient and a 65ch measure', () => {
    const css = read('legal.css');
    for (const pattern of RETIRED) assert.doesNotMatch(css, pattern);
    assert.doesNotMatch(css, /gradient|background-clip/);
    assert.match(css, /max-width: 65ch/);
  });

  it('links are readable in both schemes', () => {
    assert.ok(ratio(colors.accent.aqua, colors.bg.primary) >= 4.5);
    assert.ok(ratio(colorsDaylight.accent.aqua, colorsDaylight.bg.primary) >= 4.5);
  });

  it('offline page draws its picture inline and makes no off-origin request', () => {
    const html = read('offline.html');
    assert.ok(html.includes(pictureHtml('offline')));
    assert.doesNotMatch(html, /<img|<picture/);
    assert.doesNotMatch(html, /(?:src|href)="https?:/);
    assert.match(html, /<a class="ds-cta" href="">Try again<\/a>/);
    assert.match(html, /<meta name="robots" content="noindex">/);
    assert.ok(html.includes(`<script>${PAGE_THEME_SCRIPT}</script>`));
    assert.doesNotMatch(html, /page-theme\.js/);
  });

  it('export template has no light theme-color on its dark-only page', () => {
    assert.doesNotMatch(read('export-template.html'), /theme-color[^>]*prefers-color-scheme: light/);
  });

  for (const file of INLINE_LEGAL_PAGES) {
    it(`${file} names the site and describes the share image`, () => {
      const html = read(file);
      assert.match(html, /<meta property="og:site_name" content="Festie">/);
      assert.match(html, /<meta property="og:image:alt" content="[^"]{20,}">/);
      assert.doesNotMatch(html, /crew paths/, 'the text describes the earlier logo');
      assert.match(html, /og:image:alt" content="[^"]*Plan the festival with your crew\."/, 'the words on og-image.png');
    });
  }

  it('export template has a main landmark and no sub-12px text', () => {
    const html = read('export-template.html');
    assert.match(html, /<main>[\s\S]*__SECTIONS__[\s\S]*<\/main>/);
    assert.doesNotMatch(html, /font-size:(?:8|9|10|11)px/);
  });

  it('export template uses Clash Display and the token ground', () => {
    const html = read('export-template.html');
    assert.match(html, /h1\{font-family:'Clash Display'/);
    assert.ok(html.includes(`--ds-bg:${colors.bg.primary}`));
    assert.ok(html.includes(`--ds-text-muted:${colors.text.muted}`));
  });
});

describe('tab titles', () => {
  for (const file of ['offline.html', 'index.html', ...LEGAL_PAGES]) {
    it(`${file} title uses the middle-dot separator`, () => {
      const html = read(file);
      assert.match(html, /<title>[^<\u2014-]+ \u00b7 [^<\u2014-]+<\/title>/);
      for (const [, title] of html.matchAll(/property="og:title" content="([^"]*)"/g)) assert.match(title ?? '', / \u00b7 /);
    });
  }

  it('SPA shell title uses the middle-dot separator', () => {
    const html = fs.readFileSync(path.join(import.meta.dirname, '..', 'packages', 'web', 'index.html'), 'utf8');
    assert.match(html, /<title>[^<\u2014-]+ \u00b7 [^<\u2014-]+<\/title>/);
  });

  it('legal.css removes the browser marker from the typed-number contents list', () => {
    assert.match(read('legal.css'), /\.toc ol \{[^}]*list-style: none/);
  });
});

/** SHA-256 of `legalText` per page. Only an approved change of the legal text may change a value here. */
const LEGAL_TEXT_SHA256: Record<string, string> = {
  'terms.html': '4f00f5c07cec8391ceed08638eb5c9285ae0cde99db8c69770f86c19388f98bc',
  'privacy.html': 'd5e5ed2dcf6dc087fe9ecdc87fc916ac7f098f2a6c026dc86ecdd54805f2a3cf',
  'privacy-previous.html': '415dfb057b7e89337caf3d25309c29179108bbbfcab844628b3145159f645cbb',
  'privacy-2026-11-18.html': '0c445725f73ab2b9a0ea538eb8e39bad5cc0d1bf65568a4b58801804786bc05b',
  'support.html': '41dd3c690b616f1e63920d63974b3a8592bd27b9e125ff8a5a4da785284382bb',
  'dmca.html': 'c5dbe118a3335f6f94e0b917b466265f62e8914393649236434f8c211f8ba7f4',
  'delete-account.html': '85f5c826608dd98d2fdfca612297a760cc4bcdff8532214edcdb2789915e9f28',
  'security-whitepaper.html': '0b4af9b9b1105e170367ec4cb37fcf30089bb732610fd23a7dcdec1125ab9219',
};

/** What a legal page says: the words, links, anchors and labels of its body, without classes, comments and the drawn name. */
const legalText = (html: string) =>
  html
    .slice(html.indexOf('<body'))
    .replace(/<svg[\s\S]*?<\/svg>|<!--[\s\S]*?-->| class="[^"]*"/g, '')
    .replace(/\s+/g, ' ');

describe('legal text', () => {
  for (const file of LEGAL_PAGES) {
    it(`${file} keeps every word, link and anchor, footer included`, () => {
      const hash = createHash('sha256').update(legalText(read(file))).digest('hex');
      assert.equal(hash, LEGAL_TEXT_SHA256[file], `The text of ${file} changed. If the new legal text is approved, set its hash to ${hash}`);
    });
  }

  it('every legal page starts with the drawn FESTIE name, on paper too', () => {
    for (const file of LEGAL_PAGES) assert.ok(read(file).includes(`<!-- design-mark:begin -->\n${brandSvg('name')}\n`), file);
    const print = read('legal.css').split('@media print')[1] ?? '';
    assert.match(print, /--ds-name-flag: #000/);
    assert.doesNotMatch(print, /legal-nav[^}]*display: none/);
  });
});

describe('legal page structure, targets and meta', () => {
  for (const file of LEGAL_PAGES) {
    const inline = INLINE_LEGAL_PAGES.includes(file);
    it(`${file} has a skip link, a main target, a description, the theme script and a footer`, () => {
      const html = read(file);
      assert.match(html, /<a class="skip-link" href="#main">/);
      assert.match(html, /<main id="main">/);
      assert.match(html, /<meta name="description" content="[^"]{20,}">/);
      assert.ok(
        html.includes(inline ? `<script>${PAGE_THEME_SCRIPT}</script>` : '<script src="/page-theme.js"></script>'),
        'theme script',
      );
      assert.match(html, /<footer>[\s\S]*<a href="\/privacy\.html">[\s\S]*<a href="\/terms\.html">/);
    });

    it(`${file} gives every h2 a unique id`, () => {
      if (file === 'security-whitepaper.html') return; // its sections carry the ids
      const html = read(file);
      const ids = [...html.matchAll(/<h2 id="([^"]+)">/g)].map((m) => m[1]);
      assert.equal(ids.length, (html.match(/<h2/g) || []).length);
      assert.equal(new Set(ids).size, ids.length);
    });
  }

  for (const file of INLINE_LEGAL_PAGES) {
    it(`${file} has a canonical link and Open Graph tags`, () => {
      const html = read(file);
      assert.match(html, /<link rel="canonical" href="https:\/\/festie\.us\/[^"]+">/);
      for (const p of ['og:title', 'og:description', 'og:image']) assert.ok(html.includes(`property="${p}"`), p);
      assert.ok(html.includes('content="https://festie.us/og-image.png"'));
    });
  }

  it('privacy-previous is noindex with its own h1', () => {
    const html = read('privacy-previous.html');
    assert.match(html, /<meta name="robots" content="noindex">/);
    assert.match(html, /<h1>Previous Privacy Policy<\/h1>/);
  });

  it('privacy-2026-11-18 is noindex with its own h1', () => {
    const html = read('privacy-2026-11-18.html');
    assert.match(html, /<meta name="robots" content="noindex">/);
    assert.match(html, /<h1>Privacy Policy of November 18, 2026<\/h1>/);
  });

  for (const file of ['privacy.html', 'terms.html']) {
    it(`${file} has a contents list that links to every h2`, () => {
      const html = read(file);
      const toc = html.match(/<nav class="toc"[\s\S]*?<\/nav>/)?.[0] ?? '';
      for (const [, id] of html.matchAll(/<h2 id="([^"]+)">(?!In short)/g)) assert.ok(toc.includes(`href="#${id}"`), id);
    });
  }

  it('legal.css makes links 44 px, pads the dmca card and keeps the skip link reachable', () => {
    const css = read('legal.css');
    assert.match(css, /footer a \{[^}]*min-height: 44px/);
    assert.match(css, /\.legal-nav \.ds-lockup \{[^}]*min-width: 44px; min-height: 44px/);
    assert.match(css, /div\.highlight \{ padding: 1rem 1\.25rem/);
    assert.match(css, /\.skip-link:not\(:focus\)/);
  });

  it('page-theme.js reads the persisted choice and sets data-theme only when not following the system', () => {
    const js = read('page-theme.js');
    assert.ok(js.includes(PAGE_THEME_SCRIPT));
    assert.ok(PAGE_THEME_CSP_HASH.startsWith("'sha256-"));
    assert.ok(js.includes('festie-ui-theme-v1'));
    assert.match(js, /followSystemTheme === false/);
    assert.match(js, /dataset\.theme = s\.theme/);
  });
});

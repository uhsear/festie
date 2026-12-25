// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Writes the generated parts of the static pages from lib/design-css.ts, so a token change
 * reaches them with one command:
 *
 *   node --import tsx/esm scripts/build-legal-css.ts           write the files
 *   node --import tsx/esm scripts/build-legal-css.ts --check   fail when a committed file is stale
 *
 * Generated: public/legal.css (the archived privacy pages still link it), the inline mark, legal css and
 * theme script in each current legal page, all of public/offline.html, the token block and the inline
 * name in public/export-template.html, and
 * public/page-theme.js. The legal pages inline their css and the theme script so the first paint waits for
 * no second request; the CSP covers both through the hashes lib/helpers.ts takes from these files. The
 * offline page and the export must stay self-contained (the offline page is shown with no network, the
 * export is saved and sent). Generated parts of HTML files sit between marker comments.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { brandCss, brandSvg } from '../lib/brand-html';
import { ctaCss, designCss, FONT_DISPLAY, stageVars, webFontFaceCss } from '../lib/design-css';
import { messagePage } from '../lib/helpers/public-page';
import { LEGAL_PAGES } from '../lib/legal-pages';
import { PAGE_THEME_SCRIPT } from '../lib/page-theme-script';
import { radii } from '../packages/shared/src/tokens/radii';
import { wordSpacing } from '../packages/shared/src/tokens/typography';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

const LEGAL_CSS = `
/* Legal pages. The values above come from the shared tokens; the rules below only place them. */
body { max-width: 44rem; margin: 0 auto; padding: 16px 16px 64px; font-size: 1rem; line-height: 1.5; overflow-wrap: break-word; }
h1 { font-size: min(2rem, 41.6px); letter-spacing: 0; line-height: 1.15; margin: 1.5rem 0 0.5rem; color: var(--ds-text); }
h2 { font: 700 min(1.25rem, 28px)/1.15 ${FONT_DISPLAY}; word-spacing: ${wordSpacing.display}em; margin: 2.5rem 0 0.5rem; color: var(--ds-text); }
h3 { font-size: 1rem; margin: 1.5rem 0 0.5rem; color: var(--ds-text); }
p, li { max-width: 65ch; }
ul, ol { margin: 1rem 0 1rem 1.5rem; padding: 0; }
li { margin-bottom: 0.5rem; }
a { color: var(--ds-accent); text-underline-offset: 3px; }
:focus-visible { outline: 2px solid var(--ds-accent); outline-offset: 2px; }
strong { color: var(--ds-text); }
.legal-nav { display: flex; align-items: center; min-height: 44px; margin-bottom: 1.5rem; }
.legal-nav .ds-lockup { min-width: 44px; min-height: 44px; }
.skip-link:not(:focus) { position: absolute; left: -9999px; }
.skip-link { display: inline-flex; align-items: center; min-height: 44px; padding: 0 1rem; margin-bottom: 0.5rem; border-radius: 999px; background: var(--ds-accent); color: var(--ds-accent-ink); font-size: 0.875rem; font-weight: 700; text-decoration: none; }
.effective-date a { display: inline-block; padding: 0.75rem 0; margin: -0.75rem 0; }
.effective-date, .document-meta { color: var(--ds-text-secondary); font-size: 0.875rem; margin: 0 0 1.5rem; }
.document-meta { display: flex; flex-wrap: wrap; gap: 0.5rem 2rem; }
.document-meta span { display: flex; align-items: center; gap: 0.5rem; }
.section { margin-bottom: 1.5rem; }
.summary, .toc, .contact-info, .security-feature, .info-box, div.highlight { padding: 16px; border: 1px solid var(--ds-border); border-radius: ${radii.lg}px; background: var(--ds-card); }
:is(.summary, .toc, .contact-info, .info-box, div.highlight) > :first-child { margin-top: 0; }
:is(.summary, .toc, .contact-info, .info-box, div.highlight) > :last-child { margin-bottom: 0; }
.summary, .toc, .contact-info { margin: 2rem 0; }
.toc p { margin: 0 0 0.5rem; }
.toc ol { margin: 0; list-style: none; }
.toc li { margin-bottom: 0; }
.toc li a { display: inline-flex; align-items: center; min-height: 44px; padding-block: 8px; }
.contact-info p { margin: 0.5rem 0; }
.security-feature { margin: 1rem 0; }
.info-box { margin: 1.5rem 0; }
div.highlight { padding: 1rem 1.25rem; margin: 1.5rem 0; }
span.highlight { color: var(--ds-text); font-weight: 600; }
${ctaCss.replaceAll('.ds-cta', '.button')}
code { padding: 0.15rem 0.45rem; border: 1px solid var(--ds-border); border-radius: 8px; background: var(--ds-card); font-size: 0.9rem; overflow-wrap: anywhere; }
.table-scroll { max-width: 100%; overflow-x: auto; }
table { width: 100%; border-collapse: collapse; margin: 1.5rem 0; font-size: 0.95rem; }
th { padding: 0.75rem; text-align: left; font-weight: 600; color: var(--ds-text); border-bottom: 2px solid var(--ds-border); }
td { padding: 0.75rem; border-bottom: 1px solid var(--ds-border); }
footer { margin-top: 2.5rem; padding-top: 1.5rem; border-top: 1px solid var(--ds-border); color: var(--ds-text-secondary); font-size: 0.875rem; }
footer a { display: inline-flex; align-items: center; min-width: 44px; min-height: 44px; margin-right: 12px; color: var(--ds-text-secondary); text-decoration: none; }
footer a:hover { text-decoration: underline; }
p a[href^="mailto:"] { display: inline; padding: 0.75rem 0; margin: -0.75rem 0; }
/* Paper is white: a chosen Stage theme must not print light text on it. */
@media print {
  :root, :root[data-theme] { --ds-bg: #fff; --ds-card: #fff; --ds-text: #000; --ds-text-secondary: #222; --ds-text-muted: #333; --ds-accent: #000; --ds-accent-ink: #fff; --ds-border: #999; }
  .skip-link, .legal-nav { display: none; }
  a[href^="http"]::after { content: " (" attr(href) ")"; }
}
`;

/** The css of a legal page: tokens, fonts, base rules, brand marks and the page rules. */
const legalPageCss = `${designCss}\n${brandCss}\n${LEGAL_CSS}`;

/** Contents of public/legal.css. */
export function buildLegalCss(): string {
  return `/* Generated by scripts/build-legal-css.ts from lib/design-css.ts. Do not edit by hand. */\n${legalPageCss}`;
}

const PAGE_THEME_JS_HEADER = `// Generated by scripts/build-legal-css.ts from lib/page-theme-script.ts. Do not edit by hand.
// Applies the theme the visitor chose in the app to the server-rendered pages (legal, offline,
// invite, festival), which otherwise follow only the system colour scheme. Reads the zustand-persist
// entry of @festie/shared uiStore (THEME_STORAGE_KEY), as packages/web/public/theme-init.js does.
// The festival, invite, legal and offline pages inline the same code; this file serves the pages that
// still link it. The CSP has no 'unsafe-inline' for scripts. When the visitor follows the system
// or nothing is stored, it sets no theme and the prefers-color-scheme rules apply. It also starts
// loading the size-matched fallback faces of a stylesheet that comes before it.
`;

/** Contents of public/page-theme.js. */
export function buildPageThemeJs(): string {
  return `${PAGE_THEME_JS_HEADER}${PAGE_THEME_SCRIPT}\n`;
}

const stageDeclarations = Object.entries(stageVars)
  .map(([name, value]) => `${name}:${value};`)
  .join('');

/** Stage tokens and fonts only: the export is a dark, printable snapshot with no Daylight block. */
const exportTokens = `:root{color-scheme:dark;${stageDeclarations}}
${webFontFaceCss}\n${brandCss}`;

/**
 * The whole of public/offline.html: the message page of the server. The service worker serves it in place of the page
 * the visitor wanted, so the empty href of the button loads that page again. It is a link, because the CSP
 * (script-src-attr none) blocks an inline onclick handler.
 */
const offlinePage = messagePage({
  title: "You're offline",
  line: "We couldn't reach Festie. Try again when you have signal.",
  picture: 'offline',
  button: { label: 'Try again', href: '' },
  pageTitle: 'Offline',
  extraHead: '<link rel="manifest" href="/manifest.webmanifest">',
});

type Block = 'design-css' | 'legal-css' | 'design-mark' | 'design-name' | 'page-theme';

const isCssBlock = (name: Block) => name === 'design-css' || name === 'legal-css';
const begin = (name: Block) => (isCssBlock(name) ? `/* ${name}:begin */` : `<!-- ${name}:begin -->`);
const end = (name: Block) => (isCssBlock(name) ? `/* ${name}:end */` : `<!-- ${name}:end -->`);

/** Replaces the text between a block's markers. Throws when the markers are missing. */
export function replaceBlock(html: string, name: Block, content: string): string {
  const from = html.indexOf(begin(name));
  const to = html.indexOf(end(name));
  if (from === -1 || to === -1 || to < from) throw new Error(`Missing ${name} markers`);
  return `${html.slice(0, from + begin(name).length)}\n${content}\n${html.slice(to)}`;
}

export { LEGAL_PAGES };

/** The pages that inline legal.css and the theme script. The two archived privacy pages keep linking them. */
export const INLINE_LEGAL_PAGES = LEGAL_PAGES.filter((file) => !file.startsWith('privacy-'));

const inlineThemeScript = `<script>${PAGE_THEME_SCRIPT}</script>`;

/** Expected full text of every generated file, keyed by file name under public/. */
export function buildAll(read: (file: string) => string): Record<string, string> {
  const mark = brandSvg('mark');
  return {
    'legal.css': buildLegalCss(),
    'page-theme.js': buildPageThemeJs(),
    ...Object.fromEntries(
      LEGAL_PAGES.map((file) => {
        const html = replaceBlock(read(file), 'design-mark', mark);
        if (!INLINE_LEGAL_PAGES.includes(file)) return [file, html];
        return [file, replaceBlock(replaceBlock(html, 'legal-css', legalPageCss), 'page-theme', inlineThemeScript)];
      }),
    ),
    'offline.html': offlinePage,
    'export-template.html': replaceBlock(replaceBlock(read('export-template.html'), 'design-css', exportTokens), 'design-name', brandSvg('name')),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  const read = (file: string) => fs.readFileSync(path.join(PUBLIC_DIR, file), 'utf8');
  const stale: string[] = [];
  for (const [file, text] of Object.entries(buildAll(read))) {
    const target = path.join(PUBLIC_DIR, file);
    const current = fs.existsSync(target) ? read(file) : '';
    if (current === text) continue;
    if (check) stale.push(file);
    else fs.writeFileSync(target, text);
  }
  if (stale.length) {
    console.error(`Stale generated files: ${stale.join(', ')}. Run: node --import tsx/esm scripts/build-legal-css.ts`);
    process.exit(1);
  }
}

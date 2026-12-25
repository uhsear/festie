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
 * theme script in each current legal page, the token block, the inline picture and the theme script in
 * public/offline.html, the token block and the inline name in public/export-template.html, and
 * public/page-theme.js. The legal pages inline their css and the theme script so the first paint waits for
 * no second request; the CSP covers both through the hashes lib/helpers.ts takes from these files. The
 * offline page and the export must stay self-contained (the offline page is shown with no network, the
 * export is saved and sent). Generated parts of HTML files sit between marker comments.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { brandCss, brandSvg, pictureCss, pictureHtml } from '../lib/brand-html';
import { designCss, stageVars, webFontFaceCss } from '../lib/design-css';
import { LEGAL_PAGES } from '../lib/legal-pages';
import { PAGE_THEME_SCRIPT } from '../lib/page-theme-script';
import { colors } from '../packages/shared/src/tokens/colors';
import { colorsDaylight } from '../packages/shared/src/tokens/colorsDaylight';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

const LEGAL_CSS = `
/* Legal pages. The values above come from the shared tokens; the rules below only place them. */
body { max-width: 56rem; margin: 0 auto; padding: 1.5rem 1.5rem 4rem; font-size: 1rem; line-height: 1.6; overflow-wrap: break-word; }
h1 { font-size: 2rem; line-height: 1.15; margin: 1.5rem 0 0.5rem; color: var(--ds-text); }
h2 { font-size: 1.3rem; line-height: 1.25; margin: 2.5rem 0 1rem; padding-bottom: 0.5rem; border-bottom: 1px solid var(--ds-border); color: var(--ds-text); }
h3 { font-size: 1.1rem; line-height: 1.3; margin: 1.5rem 0 0.75rem; color: var(--ds-text); }
p, li { max-width: 65ch; }
ul, ol { margin: 1rem 0 1rem 1.5rem; padding: 0; }
li { margin-bottom: 0.5rem; }
a { color: var(--ds-accent); text-underline-offset: 3px; }
a:focus-visible, .table-scroll:focus-visible { outline: 2px solid var(--ds-accent); outline-offset: 2px; }
strong { color: var(--ds-text); }
.legal-nav { display: flex; align-items: center; min-height: 44px; margin-bottom: 1.5rem; }
.legal-nav .ds-lockup { min-width: 44px; min-height: 44px; }
.skip-link:not(:focus) { position: absolute; left: -9999px; }
.skip-link { display: inline-flex; align-items: center; min-height: 44px; padding: 0 1rem; margin-bottom: 0.5rem; background: var(--ds-card); border: 1px solid var(--ds-border); border-radius: 8px; }
.effective-date a { display: inline-block; padding: 0.75rem 0; margin: -0.75rem 0; }
.effective-date, .document-meta { color: var(--ds-text-muted); font-size: 0.9rem; margin: 0 0 2rem; }
.document-meta { display: flex; flex-wrap: wrap; gap: 0.5rem 2rem; }
.document-meta span { display: flex; align-items: center; gap: 0.5rem; }
.section { margin-bottom: 1.5rem; }
.summary, .toc, .contact-info, .security-feature, .info-box, .highlight { border: 1px solid var(--ds-border); border-radius: 8px; background: var(--ds-card); }
.summary { padding: 0.5rem 1.25rem; margin: 2rem 0; }
.summary h2 { border-bottom: none; margin-top: 1rem; }
.toc, .contact-info { padding: 1.5rem; margin: 2rem 0; }
.toc h3 { margin-top: 0; }
.toc p { margin: 0 0 0.5rem; }
.toc ol { margin: 0; list-style: none; }
.toc li { margin-bottom: 0; }
.toc li a { display: inline-flex; align-items: center; min-height: 44px; padding-block: 8px; }
.contact-info p { margin: 0.5rem 0; }
.security-feature { padding: 1rem; margin: 1rem 0; }
.info-box { padding: 1.25rem; margin: 1.5rem 0; border-left: 4px solid var(--ds-accent); }
.highlight { padding: 0.1rem 0.3rem; }
div.highlight { padding: 1rem 1.25rem; margin: 1.5rem 0; }
.button { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 0 1.5rem; border-radius: 999px; background: var(--ds-accent); color: var(--ds-accent-ink); font-weight: 600; text-decoration: none; }
code { padding: 0.15rem 0.45rem; border: 1px solid var(--ds-border); border-radius: 4px; background: var(--ds-card); font-size: 0.9rem; overflow-wrap: anywhere; }
.table-scroll { max-width: 100%; overflow-x: auto; }
table { width: 100%; border-collapse: collapse; margin: 1.5rem 0; font-size: 0.95rem; }
th { padding: 0.75rem; text-align: left; font-weight: 600; color: var(--ds-text); border-bottom: 2px solid var(--ds-border); }
td { padding: 0.75rem; border-bottom: 1px solid var(--ds-border); }
footer { margin-top: 3rem; padding-top: 1.5rem; border-top: 1px solid var(--ds-border); color: var(--ds-text-muted); font-size: 0.9rem; }
footer a { display: inline-flex; align-items: center; min-height: 44px; margin-right: 0.5rem; padding: 0 0.5rem; }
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

const warningVar = (c: typeof colors | typeof colorsDaylight) => `--ds-warning: ${c.accent.amber};`;

/** The amber of the offline picture, in the same four scheme blocks as `designCss`. */
const warningCss = `:root { ${warningVar(colors)} }
@media (prefers-color-scheme: light) { :root { ${warningVar(colorsDaylight)} } }
:root[data-theme="stage"] { ${warningVar(colors)} }
:root[data-theme="daylight"] { ${warningVar(colorsDaylight)} }`;

/** The offline page needs both schemes, the fonts, the base rules and the CTA pill, inline. */
const offlineTokens = `${designCss}\n${warningCss}\n${pictureCss}`;

type Block = 'design-css' | 'legal-css' | 'design-mark' | 'design-name' | 'design-picture' | 'page-theme';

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
    'offline.html': replaceBlock(replaceBlock(replaceBlock(read('offline.html'), 'design-css', offlineTokens), 'design-picture', pictureHtml('offline')), 'page-theme', inlineThemeScript),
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

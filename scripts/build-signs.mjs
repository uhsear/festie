// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Writes packages/shared/src/brand/signs.ts: the signs that the phone draws, as path data from the Lucide
 * version that the web installs, so both apps show one drawing for one meaning.
 *
 *   node scripts/build-signs.mjs           write the file (after a change to the list or a new Lucide version)
 *   node scripts/build-signs.mjs --check   fail when the file differs
 *
 * A meeting point, a clash, the picks and the five tabs are Festie's own icons (icons.ts), so they are not here.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'packages/shared/src/brand/signs.ts');

/** Lucide names, by the place that needs them. The meaning stands behind a name that does not say it. */
const NAMES = [
  // Every day
  'arrow-up', // Guide me
  'x',
  'share-2', // the one share sign
  'trash-2',
  'external-link',
  'sliders-horizontal', // filters
  'search',
  'bell',
  'bell-off',
  'bell-ring',
  'circle-alert', // failed, urgent
  'triangle-alert', // warning
  'cloud-off', // offline
  'footprints', // walk
  'clock',
  'check', // done, chosen
  'circle-check',
  'locate-fixed', // where am I
  'map-pin',
  'plus',
  'minus',
  'arrow-left',
  'arrow-right-left',
  'chevron-down',
  'chevron-left',
  'chevron-right',
  'chevron-up',
  'ellipsis',
  'ellipsis-vertical',
  'info',
  'circle-help',
  'zap', // Now & Next
  'play',
  'skip-forward',
  'sun',
  'moon',
  'battery-low',
  'layout-grid',
  'columns-3', // grid of stages
  'list',
  'zoom-in',
  'zoom-out',
  'download',
  'copy',
  'pencil',
  'refresh-cw',
  'rotate-ccw',
  'undo-2',
  'redo-2',
  'calendar',
  'calendar-clock', // times are not out yet
  'calendar-days',
  'calendar-plus',
  'image-down', // save image
  'images', // photo album
  'archive', // finished festival
  'trophy',
  'sticky-note',
  // Rating, low to high
  'thumbs-down',
  'meh',
  'thumbs-up',
  'smile',
  'flame',
  // People and account
  'flashlight', // beacon
  'house', // Home Base
  'vote', // ballot: a poll
  'tent', // at camp, a festival
  'coffee', // taking a break
  'hourglass', // running late
  'life-buoy', // lost, come find me
  'crown', // owner
  'repeat', // every day
  'ban', // blocked
  'scale', // split unevenly
  'link',
  'history',
  'qr-code',
  'message-circle', // spot in your status
  'user-plus',
  'user-round',
  'user-x',
  'smartphone', // signed in on a phone
  'monitor', // signed in on a computer
  'globe', // public page
  'settings',
  'shield-check',
  'key-round',
  'lock',
  'eye', // show, preview
  'eye-off',
  'mail',
  'mail-warning',
  'camera',
  'vibrate',
  'sparkles', // how Festie works
  'log-in',
  'log-out',
  // Money
  'wallet',
  'utensils',
  'beer',
  'car',
  'bed-double',
  'ticket',
  'hand-coins',
  'banknote',
  // Organizer and admin
  'layout-dashboard',
  'user',
  'users', // crews
  'scroll-text', // audit log
  'chart-column', // analytics
  'building-2', // organization
  'music', // artist
  'user-check', // artist review
  'message-square-warning', // report
  'send', // publish request
  'upload', // import
  'megaphone', // announcement
  'activity',
  'cloud-rain',
  'crosshair', // enter coordinates
  'git-merge', // merge artists
  'badge-check',
  'clipboard-paste',
  'image-up',
];

const web = createRequire(path.join(ROOT, 'packages/web/package.json'));
const lucideDir = path.dirname(web.resolve('lucide-react/dynamicIconImports.mjs'));
const { version } = JSON.parse(readFileSync(path.join(lucideDir, 'package.json'), 'utf8'));
const { default: icons } = await import(pathToFileURL(path.join(lucideDir, 'dynamicIconImports.mjs')).href);

const ellipse = (cx, cy, rx, ry) => `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0Z`;

/** One Lucide shape as path data. An unknown shape or attribute stops the script, so nothing is dropped in silence. */
function toPath(name, [tag, { key: _key, ...attrs }]) {
  const take = (...keys) => {
    const extra = Object.keys(attrs).filter((k) => !keys.includes(k));
    if (extra.length) throw new Error(`${name}: <${tag}> has ${extra.join(', ')}, which toPath() does not draw. Add it there.`);
    return keys.map((k) => (attrs[k] === undefined ? undefined : Number(attrs[k])));
  };
  if (tag === 'path' && Object.keys(attrs).join() === 'd') return attrs.d;
  if (tag === 'circle') {
    // The phone fills no path, so a filled dot gets a round point in its middle, which closes it.
    const dot = attrs.fill === 'currentColor' && Number(attrs.r) <= 1;
    if (dot) delete attrs.fill;
    const [cx, cy, r] = take('cx', 'cy', 'r');
    return ellipse(cx, cy, r, r) + (dot ? `M${cx} ${cy}h.01` : '');
  }
  if (tag === 'ellipse') return ellipse(...take('cx', 'cy', 'rx', 'ry'));
  if (tag === 'line') {
    const [x1, y1, x2, y2] = take('x1', 'y1', 'x2', 'y2');
    return `M${x1} ${y1}L${x2} ${y2}`;
  }
  if (tag === 'rect') {
    const [x = 0, y = 0, w, h, rx, ry = rx] = take('x', 'y', 'width', 'height', 'rx', 'ry');
    if (!rx) return `M${x} ${y}h${w}v${h}h${-w}Z`;
    const corner = (dx, dy) => `a${rx} ${ry} 0 0 1 ${dx} ${dy}`;
    return (
      `M${x + rx} ${y}h${w - 2 * rx}${corner(rx, ry)}v${h - 2 * ry}${corner(-rx, ry)}` +
      `h${2 * rx - w}${corner(-rx, -ry)}v${2 * ry - h}${corner(rx, -ry)}Z`
    );
  }
  throw new Error(`${name}: toPath() does not draw <${tag}>. Add it there.`);
}

const rows = [];
for (const name of NAMES) {
  if (!icons[name]) throw new Error(`Lucide ${version} has no "${name}". Take a name from https://lucide.dev/icons.`);
  const { __iconData: icon } = await icons[name]();
  const paths = icon.node.map((shape) => `'${toPath(name, shape)}'`);
  const key = /^[a-z]+$/.test(name) ? name : `'${name}'`;
  const line = `  ${key}: [${paths.join(', ')}],`;
  rows.push(line.length <= 120 ? line : `  ${key}: [\n${paths.map((d) => `    ${d},\n`).join('')}  ],`);
}

const license = readFileSync(path.join(lucideDir, 'LICENSE'), 'utf8').trim();
const text = `/**
 * Written by scripts/build-signs.mjs from lucide-react ${version}. Do not edit: change the list there and run it.
 *
 * The signs of the phone, on a 24 grid: draw every path with a round stroke of SIGN_STROKE and no fill.
 * Only the phone reads this file. The web imports the same signs from lucide-react (lib/conceptIcons.ts),
 * and signs.test.ts compares the two, so do not export it from brand/index.ts.
 *
 * The drawings are from Lucide, under this license:
 *
${license.replace(/^/gm, ' * ').replace(/ +$/gm, '')}
 */

/** The weight of every sign outside a tab bar. The web sets the same one in styles/base.css. */
export const SIGN_STROKE = 1.75;

export const SIGNS = {
${rows.join('\n')}
} satisfies Record<string, readonly string[]>;

export type SignName = keyof typeof SIGNS;
`;

if (process.argv.includes('--check')) {
  const now = readFileSync(OUT, 'utf8').replaceAll('\r\n', '\n');
  if (now !== text) {
    console.error('signs.ts differs from the installed Lucide version. Run `node scripts/build-signs.mjs` and commit the file.');
    process.exit(1);
  }
} else {
  writeFileSync(OUT, text);
}
console.log(`${NAMES.length} signs, lucide-react ${version}`);

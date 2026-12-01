// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.
//
// Caption and end-frame cards for the store videos, as transparent PNGs the size of the target frame.
// Chromium renders them so the type is Space Grotesk from the repo's own OFL file on every platform.
// Clash Display stays out of added type until owner decision D4 clears its licence for marketing.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const dataUri = (path, mime) => `data:${mime};base64,${readFileSync(join(ROOT, path)).toString('base64')}`;
const escapeHtml = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

function cardHtml({ target, layout, beat, capture, standin, lockup }) {
  const { width: W, height: H } = target;
  const k = W / layout.refWidth;
  const left = capture ? capture.x : (W - layout.captureWidth * k) / 2;
  const place = capture ? `bottom:${H - capture.y + layout.captionGap * k}px` : `top:${beat.captionY * k}px`;
  const font = dataUri('packages/web/public/fonts/space-grotesk/space-grotesk-latin.woff2', 'font/woff2');
  const mark = dataUri('docs/brand/lockup-stacked.svg', 'image/svg+xml');
  // The disclosure sits above the caption, so the caption is the last line a viewer reads.
  const disclosure = beat.disclosure ? `<span id="disclosure">${escapeHtml(beat.disclosure)}</span>` : '';
  return `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:"Space Grotesk";src:url(${font}) format("woff2");font-weight:300 700}
html,body{margin:0;width:${W}px;height:${H}px;background:transparent;font-family:"Space Grotesk"}
div,img{position:absolute;box-sizing:border-box}
#caption{left:${left}px;${place};font-weight:600;font-size:${layout.captionPx * k}px;line-height:1.05;
  white-space:pre;color:${layout.captionColor};letter-spacing:-0.01em}
#edge{border:1px solid ${layout.hairline}}
#disclosure{display:block;margin-bottom:${layout.disclosureGap * k}px;font-weight:500;font-size:${layout.disclosurePx * k}px;
  letter-spacing:0;color:${layout.disclosureColor}}
#lockup{right:${left}px;${place};height:${layout.lockupHeight * k}px}
#standin{left:${left + 12 * k}px;top:${(capture ? capture.y : 16) + 12 * k}px;font-weight:500;font-size:${20 * k}px;color:#9999bb}
</style>
${capture ? `<div id="edge" style="left:${capture.x}px;top:${capture.y}px;width:${capture.w}px;height:${capture.h}px"></div>` : ''}
${beat.caption ? `<div id="caption">${disclosure}${escapeHtml(beat.caption)}</div>` : ''}
${beat.lockup && lockup ? `<img id="lockup" src="${mark}">` : ''}
${standin ? '<div id="standin">Stand-in footage. Not for upload.</div>' : ''}`;
}

/** Fails when the type is not Space Grotesk, the caption leaves the frame's side margin, or the caption comes within `gap` px of the lockup. */
async function checkCard(page, beat, target, gap) {
  const state = await page.evaluate(async (gap) => {
    await document.fonts.ready;
    const box = document.querySelector('#caption')?.getBoundingClientRect();
    const mark = document.querySelector('#lockup')?.getBoundingClientRect();
    const overlap = Boolean(box && mark && box.left < mark.right + gap && mark.left - gap < box.right && box.top < mark.bottom + gap && mark.top - gap < box.bottom);
    return { font: document.fonts.check('600 20px "Space Grotesk"'), left: box?.left, right: box?.right, top: box?.top, overlap };
  }, gap);
  if (!state.font) throw new Error('Space Grotesk did not load. Check packages/web/public/fonts/space-grotesk.');
  if (state.left === undefined) return;
  if (state.right > target.width - state.left || state.top < 0) {
    throw new Error(`Beat ${beat.id} caption does not fit ${target.width} px. Break the line in storyboard.json.`);
  }
  if (state.overlap) throw new Error(`Beat ${beat.id} caption is within ${gap} px of the lockup at ${target.width} px. Break the line in storyboard.json.`);
}

/** Writes one PNG per card. cards is [{ beat, capture, standin, file }]. */
export async function renderCards({ target, layout, cards, lockup }) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: target.width, height: target.height }, deviceScaleFactor: 1 });
    for (const card of cards) {
      await page.setContent(cardHtml({ target, layout, lockup, ...card }));
      await checkCard(page, card.beat, target, (layout.captionGap * target.width) / layout.refWidth);
      await page.screenshot({ path: card.file, omitBackground: true });
    }
  } finally {
    await browser.close();
  }
}

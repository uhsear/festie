// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import crypto from 'node:crypto';

/**
 * The theme bootstrap of the server-rendered pages, as one string. The festival and invite pages inline
 * it, so the first paint needs no extra request; the same text goes into the static pages and into
 * public/page-theme.js through scripts/build-legal-css.ts. Pages inline it, so every route that sends
 * such a page adds PAGE_THEME_CSP_HASH to its script-src instead of 'unsafe-inline'.
 */
export const PAGE_THEME_SCRIPT = `try {
  var t = JSON.parse(localStorage.getItem('festie-ui-theme-v1') || 'null');
  var s = t && t.state;
  if (s && s.followSystemTheme === false && (s.theme === 'stage' || s.theme === 'daylight')) {
    document.documentElement.dataset.theme = s.theme;
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i++) metas[i].setAttribute('content', s.theme === 'daylight' ? '#f4f4f7' : '#0a0a0a');
  }
} catch (e) {
  /* storage unavailable or malformed: keep the system scheme */
}`;

/** The tag the pages embed. `nonceAttr` is ` nonce="..."` for a page whose CSP allows scripts by nonce only. */
export const pageThemeInlineTag = (nonceAttr = '') => `<script${nonceAttr}>${PAGE_THEME_SCRIPT}</script>`;

/** CSP source expression of the inline script, computed once at module load from the same string. */
export const PAGE_THEME_CSP_HASH = `'sha256-${crypto.createHash('sha256').update(PAGE_THEME_SCRIPT, 'utf8').digest('base64')}'`;

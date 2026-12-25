process.env.REDIS_ENABLED = 'false';

import assert from 'node:assert/strict';
import fs, { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import express from 'express';
import request from 'supertest';

import { configureMiddleware } from '../lib/middleware';
import { ErrorCodes, sendError } from '../lib/response';
import createPageRoutes from '../routes/pages';
import {
  baseCss,
  chosenThemeCss,
  ctaCss,
  ctaQuietCss,
  daylightCss,
  daylightVars,
  designCss,
  emailColors,
  emailColorsDark,
  fontFaceCss,
  headSnippet,
  linksCss,
  partsCss,
  stageRootCss,
  stageVars,
  webFontFaceCss,
} from '../lib/design-css';
import { buttonSize } from '../packages/shared/src/tokens/buttons';
import { colors } from '../packages/shared/src/tokens/colors';
import { colorsDaylight } from '../packages/shared/src/tokens/colorsDaylight';
import { fontFamily } from '../packages/shared/src/tokens/typography';
import { contrastRatioRgb, parseHex } from '../packages/shared/src/utils/contrast';
import { buildLegalCss } from '../scripts/build-legal-css';

const ratio = (a: string, b: string) => contrastRatioRgb(parseHex(a)!, parseHex(b)!);

describe('design-css token parity', () => {
  for (const [name, vars, palette, css] of [
    ['Stage', stageVars, colors, stageRootCss],
    ['Daylight', daylightVars, colorsDaylight, daylightCss],
  ] as const) {
    it(`${name} block carries the token values`, () => {
      assert.equal(vars['--ds-bg'], palette.bg.primary);
      assert.equal(vars['--ds-card'], palette.bg.card);
      assert.equal(vars['--ds-border'], palette.border.default);
      assert.equal(vars['--ds-text'], palette.text.primary);
      assert.equal(vars['--ds-text-secondary'], palette.text.secondary);
      assert.equal(vars['--ds-text-muted'], palette.text.muted);
      assert.equal(vars['--ds-danger'], palette.text.danger);
      assert.equal(vars['--ds-accent'], palette.accent.aqua);
      assert.equal(vars['--ds-accent-ink'], palette.text.onLightAccent);
      for (const [prop, value] of Object.entries(vars)) assert.ok(css.includes(`${prop}: ${value};`), prop);
    });

    it(`${name} body text, muted text and CTA ink pass 4.5:1`, () => {
      assert.ok(ratio(vars['--ds-text']!, vars['--ds-bg']!) >= 4.5, 'text');
      assert.ok(ratio(vars['--ds-text-secondary']!, vars['--ds-bg']!) >= 4.5, 'secondary');
      assert.ok(ratio(vars['--ds-text-muted']!, vars['--ds-bg']!) >= 4.5, 'muted');
      assert.ok(ratio(vars['--ds-accent-ink']!, vars['--ds-accent']!) >= 4.5, 'CTA ink on fill');
    });
  }

  it('Daylight applies only under prefers-color-scheme: light', () => {
    assert.match(daylightCss, /^@media \(prefers-color-scheme: light\) \{ :root \{/);
  });

  it('a chosen theme overrides the system scheme with the same token values', () => {
    assert.ok(designCss.includes(chosenThemeCss));
    assert.ok(designCss.indexOf(chosenThemeCss) > designCss.indexOf(daylightCss));
    for (const [theme, vars] of [['stage', stageVars], ['daylight', daylightVars]] as const) {
      const rule = chosenThemeCss.split('\n').find((l) => l.startsWith(`:root[data-theme="${theme}"]`)) ?? '';
      for (const [prop, value] of Object.entries(vars)) assert.ok(rule.includes(`${prop}: ${value};`), `${theme} ${prop}`);
    }
  });

  for (const [name, mail] of [['light', emailColors], ['dark', emailColorsDark]] as const) {
    it(`${name} email colours are solid hex and pass 4.5:1`, () => {
      for (const value of Object.values(mail)) assert.match(value, /^#[0-9a-f]{6}$/i);
      for (const ground of [mail.ground, mail.card]) {
        for (const role of ['text', 'textSecondary', 'textMuted', 'link', 'danger'] as const) {
          assert.ok(ratio(mail[role], ground) >= 4.5, `${role} on ${ground}`);
        }
      }
      assert.ok(ratio(mail.accentInk, mail.accent) >= 4.5, 'button ink');
    });
  }

  it('email is light inline, dark in the dark scheme, with one button for both', () => {
    assert.equal(emailColors.card, colorsDaylight.bg.card);
    assert.equal(emailColorsDark.ground, colors.bg.primary);
    assert.deepEqual([emailColors.accent, emailColors.accentInk], [emailColorsDark.accent, emailColorsDark.accentInk]);
  });

  it('names the base rules, a 52 px aqua pill and the head snippet', () => {
    assert.match(baseCss, /text-wrap: balance/);
    assert.match(baseCss, /text-wrap: pretty/);
    assert.match(baseCss, /tabular-nums/);
    assert.match(baseCss, /-webkit-font-smoothing: antialiased/);
    assert.match(ctaCss, /min-height: 52px/);
    assert.match(ctaCss, /border-radius: 999px/);
    assert.match(headSnippet, /favicon-daylight\.svg/);
    assert.equal((headSnippet.match(/name="theme-color"/g) || []).length, 2);
    assert.ok(designCss.includes(fontFaceCss));
  });

  it('draws the large and the standard button of the app, and the same button on the legal pages', () => {
    const rule = (css: string, selector: string) => css.split('\n').find((line) => line.startsWith(`${selector} {`)) ?? '';
    const large = rule(ctaCss, '.ds-cta');
    for (const part of ['min-height: 52px', 'padding: 8px 18px', 'font-size: min(1rem, 20.8px)', 'font-weight: 700']) assert.ok(large.includes(part), part);
    assert.deepEqual([buttonSize.lg.height, buttonSize.lg.side, buttonSize.lg.text], [52, 18, 16]);
    const quiet = rule(ctaQuietCss, '.ds-cta-quiet');
    for (const part of ['min-height: 44px', 'padding: 6px 16px', 'font-size: 0.875rem', 'font-weight: 600']) assert.ok(quiet.includes(part), part);
    assert.equal(rule(buildLegalCss(), '.button'), large.replace('.ds-cta', '.button'));
  });

  it('gives a card, a tile, a rail and a face the measures of the app, and a legal link 44 px both ways', () => {
    assert.match(partsCss, /\.ds-card \{[^}]*border-radius: 20px/);
    assert.match(partsCss, /\.ds-tile \{[^}]*border-radius: 12px/);
    assert.match(partsCss, /\.ds-stage::before \{[^}]*width: 4px/);
    assert.match(partsCss, /\.ds-face \{[^}]*border: 2px solid #ffffff/);
    assert.match(linksCss, /\.ds-links a \{[^}]*min-width: 44px; min-height: 44px/);
  });

  it('keeps the button readable under the pointer, and still under Reduce Motion', () => {
    for (const vars of [stageVars, daylightVars]) assert.ok(ratio(vars['--ds-accent-ink']!, vars['--ds-accent-hover']!) >= 4.5);
    assert.match(ctaCss, /\.ds-cta:active \{ scale: 0\.96; \}/);
    assert.match(ctaCss, /prefers-reduced-motion: reduce\) \{ \.ds-cta:active \{ scale: 1; \} \}/);
  });

  it('keeps the bright mail button in light mail, because 12:1 survives a mail app that changes colours', () => {
    assert.equal(emailColors.accent, colors.accent.aqua);
    assert.ok(ratio(emailColors.accentInk, emailColors.accent) >= 12);
  });
});

describe('design-css fallback faces', () => {
  const face = (family: string) => fontFaceCss.split('\n').find((line) => line.includes(`font-family: '${family}'`) && line.includes('local('));

  it('matches the Clash Display 700 weight, so the h1 does not shift when the web font swaps in', () => {
    const line = face('Clash Display Fallback')!;
    assert.ok(line, 'face missing');
    assert.match(line, /src: local\('Arial Bold'\), local\('Arial-BoldMT'\)/);
    assert.match(line, /font-weight: 700/);
    assert.match(line, /size-adjust: 108\.4%/);
    assert.match(designCss, /h1 \{ font-family: 'Clash Display', 'Clash Display Fallback', 'Clash Display Fallback Roboto', sans-serif; font-weight: 700/);
  });

  it('sizes the Space Grotesk fallback to Arial and puts it before system-ui in the body stack', () => {
    const line = face('Space Grotesk Fallback')!;
    assert.match(line, /src: local\('Arial'\)/);
    for (const prop of ['size-adjust: 104%', 'ascent-override: 92%', 'descent-override: 25%', 'line-gap-override: 0%']) {
      assert.ok(line.includes(prop), prop);
    }
    assert.match(baseCss, /font-family: 'Space Grotesk', 'Space Grotesk Fallback', 'Space Grotesk Fallback Roboto', system-ui, sans-serif/);
  });

  it('adds Roboto-sized faces after the Arial ones for Android, which has no Arial', () => {
    const sg = face('Space Grotesk Fallback Roboto')!;
    assert.match(sg, /src: local\('Roboto'\)/);
    for (const prop of ['size-adjust: 107%', 'ascent-override: 92%', 'descent-override: 27.3%', 'line-gap-override: 0%']) {
      assert.ok(sg.includes(prop), prop);
    }
    const cd = face('Clash Display Fallback Roboto')!;
    assert.match(cd, /src: local\('Roboto'\)/);
    assert.match(cd, /font-weight: 700/);
    for (const prop of ['size-adjust: 113.8%', 'ascent-override: 78%', 'descent-override: 22%', 'line-gap-override: 0%']) {
      assert.ok(cd.includes(prop), prop);
    }
  });

  it('leaves the shared display token, which the SPA stylesheet and DESIGN.md use, without the Roboto face', () => {
    assert.ok(!fontFamily.displayWeb.includes('Roboto'));
    assert.ok(!fontFamily.body.includes('Roboto'));
  });

  it('keeps the system faces out of the web-only list the saved export uses', () => {
    assert.ok(!webFontFaceCss.includes('local('));
    assert.ok(fontFaceCss.startsWith(webFontFaceCss));
  });
});

describe('design-css fonts', () => {
  const webPublic = path.join(import.meta.dirname, '..', 'packages', 'web', 'public');
  const urls = [...fontFaceCss.matchAll(/url\('([^']+)'\)/g)].map((m) => m[1]!);
  const festival = {
    id: 'fest-1', name: 'Test Fest', location: 'Somewhere', timeZone: 'America/New_York', b2bSeparator: 'x',
    stages: [{ id: 'main', name: 'Main', color: '#ff3366' }],
    days: [{ label: 'Friday', date: '2026-11-06', sets: [{ id: 's1', artist: 'Alpha', stageId: 'main', startTime: '20:00' }] }],
  };
  let publicDir = '';
  let app: express.Express;

  before(() => {
    publicDir = fs.mkdtempSync(path.join(os.tmpdir(), 'festie-design-css-'));
    fs.mkdirSync(path.join(publicDir, 'uploads', 'basemaps'), { recursive: true });
    const log = { info() {}, warn() {}, error() {}, debug() {} };
    const passThrough = () => (_req: any, _res: any, next: any) => next();
    const config = {
      TRUST_PROXY: false, PUBLIC_ORIGIN: 'https://festie.us', NODE_ENV: 'production', PUBLIC_DIR: publicDir,
      // The web build copies packages/web/public into dist, which the real server serves at /.
      WEB_DIST: webPublic, JSON_LIMIT: '1mb', API_VERSION: '1', REQUEST_TIMEOUT_MS: 10_000, MOBILE_ORIGINS: [],
      PROFILE_RATE_LIMIT_MAX: 100, OVERLAP_RATE_LIMIT_MAX: 100,
    };
    app = express();
    configureMiddleware(app as any, {
      express, config, log,
      state: { metrics: { totalRequests: 0, totalDuration: 0, requestCount: 0, totalErrors: 0, statusCodes: {}, endpointLatency: {} }, timers: [] },
      contentSecurityPolicy: "default-src 'self'",
      enforceAllowedOrigin: (_req: any, _res: any, next: any) => next(),
      avatarDirPath: () => path.join(publicDir, 'uploads', 'avatars'),
      isAllowedOrigin: () => false,
      setNoStore: () => {},
      getRequestIp: (req: any) => req.ip || '127.0.0.1',
      rateLimit: passThrough,
      authRateLimit: passThrough(),
      loginIpRateLimit: passThrough(),
      sendError,
      ErrorCodes,
      generateOpenAPISpec: () => ({}),
      stores: { auditLog: { insert: async () => {} } },
    } as any);
    app.use(createPageRoutes({
      express, config, log, rateLimit: passThrough, pool: { query: async () => ({ rows: [] }) },
      stores: { festivals: { findPublicIdBySlug: async () => 'fest-1' } },
      getFestivalById: async () => festival,
    } as any));
  });
  after(() => fs.rmSync(publicDir, { recursive: true, force: true }));

  it('names Clash Display, and three Space Grotesk subsets that match the web font css', () => {
    assert.equal(urls.length, 4);
    const webCss = fs.readFileSync(path.join(webPublic, '..', 'index.html'), 'utf8');
    const faces = (css: string) => [...css.matchAll(/url\('([^']+space-grotesk[^']+)'\)[^}]*?unicode-range:\s*([^;]+);/g)].map((m) => `${m[1]} ${m[2]}`).sort();
    assert.equal(faces(webCss).length, 3);
    assert.deepEqual(faces(fontFaceCss), faces(webCss));
  });

  it('serves /f/<slug> from the real page routes', async () => {
    const res = await request(app).get('/f/test-fest');
    assert.equal(res.status, 200);
    assert.match(String(res.headers['content-type']), /text\/html/);
  });

  // Clash Display is licensed and gitignored; scripts/fetch-fonts.mjs supplies it. Set
  // REQUIRE_LICENSED_FONTS=1 where the fonts must be present, so a missing file fails.
  const requireLicensed = process.env.REQUIRE_LICENSED_FONTS === '1';
  for (const url of urls) {
    const present = existsSync(path.join(webPublic, url));
    const skip = !present && url.includes('clash-display') && !requireLicensed && 'licensed font missing: run node scripts/fetch-fonts.mjs';
    it(`serves ${url} as a font through the app's static mount`, { skip }, async () => {
      assert.ok(present, `${url} is missing from packages/web/public: run node scripts/fetch-fonts.mjs`);
      const res = await request(app).get(url);
      assert.equal(res.status, 200);
      assert.match(String(res.headers['content-type']), /font\/woff2|application\/font-woff2/);
    });
  }
});

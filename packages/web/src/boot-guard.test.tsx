import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { JSDOM, VirtualConsole } from 'jsdom';
import { breeze, compileFlag, FESTIE_MARK_PATH, flagFrame } from '@festie/shared/brand';
import { within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

describe('boot page wait (public/theme-init.js)', () => {
  it.each([
    { startedAt: 100, wait: '200ms' },
    { startedAt: 400, wait: '' },
  ])('sets "$wait" when the script runs at $startedAt ms', ({ startedAt, wait }) => {
    const script = readFileSync(resolve(__dirname, '../public/theme-init.js'), 'utf8');
    const { window } = new JSDOM(`<!doctype html><script>${script}</script>`, {
      url: 'https://festie.test/',
      runScripts: 'dangerously',
      beforeParse: (w: Window) => {
        w.performance.now = () => startedAt;
      },
    });
    expect(window.document.documentElement.style.getPropertyValue('--boot-wait')).toBe(wait);
    window.close();
  });
});

describe('boot guard (public/boot-guard.js)', () => {
  const source = readFileSync(resolve(__dirname, '../public/boot-guard.js'), 'utf8');
  const origin = 'https://festie.test';
  const bootShell =
    '<div id="root"><div class="boot-shell" role="status"><span>Loading Festie…</span></div></div>';
  const windows: Array<{ close: () => void }> = [];

  // Each case gets its own window, so a listener from an earlier case cannot satisfy a later one.
  function boot(shell = bootShell, reducedMotion = false) {
    const dom = new JSDOM(`<!doctype html><body>${shell}</body>`, {
      url: `${origin}/`,
      runScripts: 'dangerously',
      virtualConsole: new VirtualConsole(),
    });
    windows.push(dom.window);
    const timers: Array<() => void> = [];
    // The guard's 20 s timer is captured, not run, so the test controls when it fires.
    dom.window.setTimeout = ((fn: () => void) => timers.push(fn)) as unknown as typeof dom.window.setTimeout;
    // jsdom has no matchMedia.
    dom.window.matchMedia = (() => ({ matches: reducedMotion })) as unknown as typeof dom.window.matchMedia;
    const { document } = dom.window;
    const runScript = (code: string) => {
      const el = document.createElement('script');
      el.textContent = code;
      document.body.append(el);
    };
    runScript(source);
    return { window: dom.window, document, ui: within(document.body), timers, runScript };
  }

  afterEach(() => {
    windows.splice(0).forEach((w) => w.close());
  });

  it('leaves the spinner alone while the bundle is still loading', () => {
    const { ui } = boot();
    expect(ui.queryByRole('alert')).toBeNull();
    expect(ui.getByText('Loading Festie…')).toBeInTheDocument();
  });

  it('swaps the spinner for a still-loading message after the timeout', () => {
    const { ui, timers } = boot();
    expect(timers).toHaveLength(1);
    timers[0]!();
    expect(ui.getByRole('alert')).toHaveTextContent('Still loading…');
    expect(ui.queryByText('Loading Festie…')).toBeNull();
    expect(ui.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
    expect(ui.getByRole('link', { name: 'Status page' })).toHaveAttribute('href', expect.stringMatching(/^https:/));
  });

  it('shows the fallback at once when a script throws on evaluation', () => {
    const { ui, runScript } = boot();
    runScript("throw new Error('boom');");
    expect(ui.getByRole('alert')).toHaveTextContent('Festie didn’t finish loading');
  });

  it('shows the fallback when an app script fails to load', () => {
    const { window, document, ui } = boot();
    const script = document.createElement('script');
    script.src = `${origin}/assets/index.js`;
    document.body.append(script);
    script.dispatchEvent(new window.Event('error'));
    expect(ui.getByRole('alert')).toBeInTheDocument();
  });

  it('shows the fallback on an unhandled rejection', () => {
    const { window, ui } = boot();
    window.dispatchEvent(new window.Event('unhandledrejection'));
    expect(ui.getByRole('alert')).toBeInTheDocument();
  });

  it('ignores errors from other origins such as browser extensions', () => {
    const { window, ui } = boot();
    window.dispatchEvent(new window.ErrorEvent('error', { message: 'x', filename: 'chrome-extension://abc/content.js' }));
    expect(ui.queryByRole('alert')).toBeNull();
  });

  it('ignores a script that fails to load from another origin', () => {
    const { window, document, ui } = boot();
    const script = document.createElement('script');
    script.src = 'https://extension.example/content.js';
    document.body.append(script);
    script.dispatchEvent(new window.Event('error'));
    expect(ui.queryByRole('alert')).toBeNull();
  });

  it.each(['link', 'img'])('ignores a failed %s load such as a blocked font', (tag) => {
    const { window, document, ui } = boot();
    const el = document.createElement(tag);
    el.setAttribute(tag === 'link' ? 'href' : 'src', 'https://fonts.example/font.css');
    document.body.append(el);
    el.dispatchEvent(new window.Event('error'));
    expect(ui.queryByRole('alert')).toBeNull();
  });

  it('does nothing once React has replaced the shell', () => {
    const { document, ui, timers, runScript } = boot();
    document.body.innerHTML = '<div id="root"><main>app</main></div>';
    timers[0]!();
    runScript("throw new Error('late');");
    expect(ui.queryByRole('alert')).toBeNull();
  });

  describe('the flag on the boot page', () => {
    const still = `<svg viewBox="0 0 512 512" width="64" height="64"><path d="${FESTIE_MARK_PATH}"></path></svg>`;
    const flagShell = bootShell.replace('<span>', `<div class="boot-flag" aria-hidden="true">${still}</div><span>`);

    it('grows from the still mark in 10 drawings, then loops over 24 drawings of the shared breeze', () => {
      const { document } = boot(flagShell);
      const svg = document.querySelector('.boot-flag svg')!;
      expect(svg).toHaveClass('waving');
      expect(svg).toHaveAttribute('viewBox', '0 0 512 17408');
      expect(svg).toHaveAttribute('height', '2176');
      const drawings = svg.querySelector('path')!.getAttribute('d')!.split('Z').slice(0, -1);
      expect(drawings).toHaveLength(34);
      expect(`${drawings[0]}Z`).toBe(FESTIE_MARK_PATH);
      const flag = compileFlag(FESTIE_MARK_PATH);
      drawings.forEach((d, i) => {
        // The grow takes 600 ms; one wave takes 2π / 0.0044 = 1428 ms.
        const ms = i < 10 ? i * 60 : 600 + ((i - 10) / 24) * ((2 * Math.PI) / 0.0044);
        // Each drawing sits 512 below the one before it.
        const moved = d.replace(/([\d.]+) (-?[\d.]+)/g, (_, x, y) => `${x} ${Math.round((y - i * 512) * 10) / 10}`);
        expect(`${moved}Z`).toBe(flagFrame(flag, ...breeze(ms)));
      });
    });

    it('stays the still mark with reduced motion', () => {
      const { document } = boot(flagShell, true);
      expect(document.querySelector('.boot-flag')!.innerHTML).toBe(still);
    });

    it('stays and stops as the still mark when the boot fails', () => {
      const { document, ui, runScript } = boot(flagShell);
      const flag = document.querySelector('.boot-flag')!;
      runScript("throw new Error('boom');");
      expect(ui.getByRole('alert')).toHaveTextContent('Festie didn’t finish loading');
      expect(ui.getByRole('alert').firstElementChild).toBe(flag);
      expect(flag).toHaveClass('still');
      expect(document.querySelector('.waving')).toBeNull();
      // The picture is cut to its first drawing.
      expect(flag.querySelector('path')!.getAttribute('d')!.startsWith(FESTIE_MARK_PATH)).toBe(true);
      expect(ui.getAllByRole('button')).toHaveLength(1);
    });

    it('goes on waving while the start is only slow, and stops if that start then fails', () => {
      const { document, ui, timers, runScript } = boot(flagShell);
      timers[0]!();
      expect(ui.getByRole('alert')).toHaveTextContent('Still loading…');
      expect(document.querySelector('.boot-flag:not(.still) .waving')).not.toBeNull();
      runScript("throw new Error('boom');");
      expect(ui.getByRole('alert')).toHaveTextContent('Festie didn’t finish loading');
      expect(ui.queryByText('Still loading…')).toBeNull();
      expect(document.querySelector('.waving')).toBeNull();
      expect(ui.getAllByRole('button')).toHaveLength(1);
      timers[0]!();
      expect(ui.queryByText('Still loading…')).toBeNull();
    });
  });
});

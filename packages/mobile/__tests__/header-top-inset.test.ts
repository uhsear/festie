// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HeaderTopInsetProvider, insetsUnderBars, useHeaderTopInset } from '../contexts/TopBannerContext';

// `tabTop` is what a native tab measures by itself; it changes only after the tab was drawn.
const env = vi.hoisted(() => ({ os: 'ios', tabTop: 59 }));
vi.mock('react-native', () => ({ Platform: { get OS() { return env.os; } } }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: env.tabTop, right: 0, bottom: 34, left: 0 }) }));

const ROOT = { top: 59, right: 0, bottom: 34, left: 0 };
const Header = () => String(useHeaderTopInset());

/** The inset a screen header takes in the same render in which the root knows whether a bar shows. */
const headerInset = (barShows: boolean) =>
  Number(renderToStaticMarkup(
    createElement(HeaderTopInsetProvider, { value: insetsUnderBars(ROOT, barShows).top }, createElement(Header)),
  ));

describe('useHeaderTopInset', () => {
  beforeEach(() => {
    env.os = 'ios';
    env.tabTop = 59;
  });

  it('leaves the status bar free when no root bar shows', () => {
    expect(headerInset(false)).toBe(59);
  });

  it('leaves the status bar free in the render that hides a bar, although the tab still reports no inset', () => {
    env.tabTop = 0;
    expect(headerInset(false)).toBe(59);
  });

  it('leaves no second gap under a root bar on iOS, although the tab reports the full inset', () => {
    expect(headerInset(true)).toBe(0);
  });

  it('keeps the inset on Android, where the root moves the navigator up by it', () => {
    env.os = 'android';
    expect(headerInset(true)).toBe(59);
  });

  it('takes only the top inset away', () => {
    expect(insetsUnderBars(ROOT, true)).toEqual({ ...ROOT, top: 0 });
  });
});

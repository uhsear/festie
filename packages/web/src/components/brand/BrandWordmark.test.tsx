import { describe, it, expect, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { FESTIE_DISPLAY_NAME, FESTIE_MARK_PATH, FESTIE_MARK_SMALL_PATH, festieNameArt } from '@festie/shared/brand';
import { colors, colorsDaylight } from '@festie/shared/tokens';
import BrandWordmark from './BrandWordmark';
import BrandMark from './BrandMark';

const partsOf = (el: Element) => [...el.querySelectorAll('path')].map((p) => ({ fill: p.getAttribute('fill'), d: p.getAttribute('d') }));

describe('BrandMark', () => {
  afterEach(() => useUIStore.setState({ theme: 'stage' }));

  it.each([
    ['stage', colors],
    ['daylight', colorsDaylight],
  ] as const)('draws the %s mark in the accent', (theme, palette) => {
    useUIStore.setState({ theme });
    const { container } = render(<BrandMark size={64} />);
    expect(partsOf(container)).toEqual([{ fill: palette.accent.aqua, d: FESTIE_MARK_PATH }]);
  });

  it('uses the small master under 32 px', () => {
    const { container } = render(<BrandMark size={20} />);
    expect(partsOf(container).map((p) => p.d)).toEqual([FESTIE_MARK_SMALL_PATH]);
  });
});

describe('BrandWordmark', () => {
  afterEach(() => useUIStore.setState({ theme: 'stage' }));

  it.each([
    ['stage', colors, undefined],
    ['daylight', colorsDaylight, undefined],
    ['stage', colors, FESTIE_DISPLAY_NAME],
    ['daylight', colorsDaylight, FESTIE_DISPLAY_NAME],
  ] as const)('draws the name in %s fills and names it for screen readers', (theme, palette, drawing) => {
    useUIStore.setState({ theme });
    const { getByTestId } = render(<BrandWordmark drawing={drawing} />);
    const el = getByTestId('brand-wordmark');
    expect(el.textContent).toBe('FESTIE');
    const art = festieNameArt(palette, drawing);
    expect(partsOf(el)).toEqual(art.parts);
    expect(el.querySelector('svg')?.getAttribute('viewBox')).toBe(art.viewBox);
  });

  it('keeps one height whatever the breakpoint classes say', () => {
    const { getByTestId } = render(<BrandWordmark height={28} />);
    expect(getByTestId('brand-wordmark').querySelector('svg')?.getAttribute('height')).toBe('28');
  });

  // What it looks like is checked in a browser: tests/e2e/accessibility.spec.ts.
  it('takes the text colour of the reader in forced colours, as the mark does', () => {
    const { container } = render(<><BrandWordmark /><BrandMark size={48} /></>);
    for (const path of container.querySelectorAll('path')) expect(path).toHaveClass('forced-colors:fill-[CanvasText]');
  });

  it('never draws the mark beside the name', () => {
    const { queryByTestId } = render(<BrandWordmark />);
    expect(queryByTestId('brand-mark')).toBeNull();
  });
});

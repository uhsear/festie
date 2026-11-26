import { describe, it, expect, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { FESTIE_MARK_PATHS, FESTIE_MARK_SMALL_PATHS, FESTIE_WORDMARK_PATH, festieMarkFills } from '@festie/shared/brand';
import { colors, colorsDaylight } from '@festie/shared/tokens';
import BrandWordmark from './BrandWordmark';
import BrandMark from './BrandMark';

const fillsOf = (el: Element) => [...el.querySelectorAll('path')].map((p) => p.getAttribute('fill'));

describe('BrandMark', () => {
  afterEach(() => useUIStore.setState({ theme: 'stage' }));

  it.each([
    ['stage', colors],
    ['daylight', colorsDaylight],
  ] as const)('draws the %s mark in token fills', (theme, palette) => {
    useUIStore.setState({ theme });
    const { container } = render(<BrandMark size={64} />);
    const f = festieMarkFills(palette);
    expect(fillsOf(container)).toEqual([f.old, f.mid, f.new, f.head]);
    expect([...container.querySelectorAll('path')].map((p) => p.getAttribute('d'))).toEqual(Object.values(FESTIE_MARK_PATHS));
  });

  it('uses the small master under 24 px', () => {
    const { container } = render(<BrandMark size={20} />);
    expect([...container.querySelectorAll('path')].map((p) => p.getAttribute('d'))).toEqual(Object.values(FESTIE_MARK_SMALL_PATHS));
  });
});

describe('BrandWordmark', () => {
  afterEach(() => useUIStore.setState({ theme: 'stage' }));

  it.each([
    ['stage', colors],
    ['daylight', colorsDaylight],
  ] as const)('draws the wordmark path in %s text.primary and names it for screen readers', (theme, palette) => {
    useUIStore.setState({ theme });
    const { getByTestId } = render(<BrandWordmark />);
    const el = getByTestId('brand-wordmark');
    expect(el.textContent).toBe('FESTIE');
    const path = el.querySelector('path');
    expect(path?.getAttribute('d')).toBe(FESTIE_WORDMARK_PATH);
    expect(path?.getAttribute('fill')).toBe(palette.text.primary);
  });

  it('keeps one height whatever the breakpoint classes say', () => {
    const { getByTestId } = render(<BrandWordmark height={28} />);
    expect(getByTestId('brand-wordmark').querySelector('svg')?.getAttribute('height')).toBe('28');
  });

  it('draws the mark only when markSize is set', () => {
    const none = render(<BrandWordmark />);
    expect(none.queryByTestId('brand-mark')).toBeNull();
    none.unmount();
    const { getByTestId } = render(<BrandWordmark markSize={32} />);
    expect(getByTestId('brand-mark').getAttribute('width')).toBe('32');
  });
});

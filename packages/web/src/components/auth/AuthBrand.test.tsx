import { describe, it, expect, vi, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { festieMarkFills } from '@festie/shared/brand';
import { colors, colorsDaylight } from '@festie/shared/tokens';
import AuthBrand from './AuthBrand';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, ...rest }: { children: React.ReactNode }) => <a {...rest}>{children}</a>,
}));

describe('AuthBrand mark', () => {
  afterEach(() => useUIStore.setState({ theme: 'stage' }));

  it.each([
    ['stage', colors],
    ['daylight', colorsDaylight],
  ] as const)('draws the %s mark in token fills', (theme, palette) => {
    useUIStore.setState({ theme });
    const { getByTestId } = render(<AuthBrand />);
    const fills = [...getByTestId('brand-mark').querySelectorAll('path')].map((p) => p.getAttribute('fill'));
    expect(fills).toEqual(Object.values(festieMarkFills(palette)));
  });
});

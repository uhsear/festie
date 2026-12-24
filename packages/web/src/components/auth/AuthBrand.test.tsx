import { describe, it, expect, vi, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { FESTIE_DISPLAY_NAME, festieNameArt } from '@festie/shared/brand';
import { colors, colorsDaylight } from '@festie/shared/tokens';
import AuthBrand from './AuthBrand';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, ...rest }: { children: React.ReactNode }) => <a {...rest}>{children}</a>,
}));

describe('AuthBrand name', () => {
  afterEach(() => useUIStore.setState({ theme: 'stage' }));

  it.each([
    ['stage', colors],
    ['daylight', colorsDaylight],
  ] as const)('draws the large %s name in token fills as the home link, with no mark beside it', (theme, palette) => {
    useUIStore.setState({ theme });
    const { getByLabelText, getByTestId, queryByTestId } = render(<AuthBrand />);
    const name = getByTestId('brand-wordmark');
    expect(getByLabelText('Festie home')).toContainElement(name);
    const paths = [...name.querySelectorAll('path')].map((p) => ({ fill: p.getAttribute('fill'), d: p.getAttribute('d') }));
    expect(paths).toEqual(festieNameArt(palette, FESTIE_DISPLAY_NAME).parts);
    expect(queryByTestId('brand-mark')).toBeNull();
  });
});

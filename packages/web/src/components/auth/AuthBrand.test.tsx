import { describe, it, expect, vi, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { festieNameArt } from '@festie/shared/brand';
import { colors, colorsDaylight } from '@festie/shared/tokens';
import AuthBrand from './AuthBrand';
import MessagePage from './MessagePage';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, ...rest }: { children: React.ReactNode }) => <a {...rest}>{children}</a>,
}));

describe('AuthBrand name', () => {
  afterEach(() => useUIStore.setState({ theme: 'stage' }));

  it.each([
    ['stage', colors],
    ['daylight', colorsDaylight],
  ] as const)('draws the one-line %s name in token fills as the home link, with no mark beside it', (theme, palette) => {
    useUIStore.setState({ theme });
    const { getByLabelText, getByTestId, queryByTestId } = render(<AuthBrand />);
    const name = getByTestId('brand-wordmark');
    expect(getByLabelText('Festie home')).toContainElement(name);
    const paths = [...name.querySelectorAll('path')].map((p) => ({ fill: p.getAttribute('fill'), d: p.getAttribute('d') }));
    expect(paths).toEqual(festieNameArt(palette).parts);
    expect(queryByTestId('brand-mark')).toBeNull();
  });

  it('stands in the same place on MessagePage, so it does not jump between sign-in and Discord', () => {
    const place = (page: React.ReactElement) => {
      const { container, getByLabelText, getByTestId, unmount } = render(page);
      const classes = [getByLabelText('Festie home').className, getByTestId('brand-wordmark').className];
      // Nothing above or around the name may move it down.
      expect(container.firstElementChild?.firstElementChild).toBe(getByLabelText('Festie home'));
      unmount();
      return classes;
    };
    expect(place(<MessagePage title="Discord" />)).toEqual(place(<AuthBrand />));
  });
});

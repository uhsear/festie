import { describe, it, expect, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';

let mockPathname = '/';
vi.mock('@tanstack/react-router', () => ({
  useLocation: () => ({ pathname: mockPathname }),
}));
vi.mock('@festie/shared/stores', () => ({
  useFestivalStore: (selector: (s: unknown) => unknown) => selector({ currentFestival: { name: 'Test Fest' } }),
}));

import RouteAnnouncer, { routeTitle } from './RouteAnnouncer';

describe('routeTitle', () => {
  it('maps known and unknown paths', () => {
    expect(routeTitle('/')).toEqual({ page: 'Schedule', festival: true });
    expect(routeTitle('/set/abc')).toEqual({ page: 'Set', festival: true });
    expect(routeTitle('/account')).toEqual({ page: 'Account', festival: false });
    for (const path of ['/map', '/rate', '/caught', '/inbox', '/friend-picks', '/manage', '/p', '/signup/finish', '/reset-password']) {
      expect(routeTitle(path).page).not.toBe('Page not found');
    }
    expect(routeTitle('/inbox').page).toBe('Notifications');
    expect(routeTitle('/forgot-password').page).toBe('Forgot password');
    expect(routeTitle('/nope')).toEqual({ page: 'Page not found', festival: false });
  });
});

describe('RouteAnnouncer', () => {
  it('sets the title, stays silent on first render, then announces navigation', async () => {
    mockPathname = '/';
    const { rerender } = render(<RouteAnnouncer />);
    expect(document.title).toBe('Schedule · Test Fest · Festie');
    expect(screen.getByRole('status')).toBeEmptyDOMElement();

    mockPathname = '/picks';
    rerender(<RouteAnnouncer />);
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/^My picks, Test Fest$/));
    expect(document.title).toBe('My picks · Test Fest · Festie');

    mockPathname = '/account';
    rerender(<RouteAnnouncer />);
    expect(document.title).toBe('Account · Festie');

    mockPathname = '/nope';
    rerender(<RouteAnnouncer />);
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/^Page not found$/));
  });

  it('announces again when the next route has the same page name, and names the festival', async () => {
    mockPathname = '/cards';
    const { rerender } = render(<RouteAnnouncer />);
    mockPathname = '/';
    rerender(<RouteAnnouncer />);
    const region = screen.getByRole('status');
    expect(region).toBeEmptyDOMElement();
    await act(async () => {
      await new Promise((r) => requestAnimationFrame(() => r(null)));
    });
    expect(region).toHaveTextContent(/^Schedule, Test Fest$/);
  });
});

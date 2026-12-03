import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useAuthStore } from '@festie/shared';

const setAdminSearch = vi.fn();
let search: { q?: string } = {};
vi.mock('./useAdminSearch', () => ({ useAdminSearch: () => [search, setAdminSearch] }));
vi.mock('./FestivalArtists', () => ({
  default: (props: Record<string, unknown>) => <div data-testid="repo">{JSON.stringify(props)}</div>,
}));

import AdminArtists from './AdminArtists';

describe('AdminArtists', () => {
  beforeEach(() => {
    setAdminSearch.mockReset();
    search = {};
    useAuthStore.setState({ user: { id: 'u1', isAdmin: true } as never });
  });

  it('shows the repository with no festival', () => {
    render(<AdminArtists />);
    expect(JSON.parse(screen.getByTestId('repo').textContent ?? '{}')).toEqual({});
  });

  it('starts the search from the q in the link', () => {
    search = { q: 'Avello' };
    render(<AdminArtists />);
    expect(JSON.parse(screen.getByTestId('repo').textContent ?? '{}')).toEqual({ initialQuery: 'Avello' });
  });

  it('links to Artist review and to Artist suggestions in Organizations', () => {
    render(<AdminArtists />);
    fireEvent.click(screen.getByRole('button', { name: 'Open Artist review' }));
    expect(setAdminSearch).toHaveBeenLastCalledWith({ tab: 'review' });
    fireEvent.click(screen.getByRole('button', { name: 'Open Artist suggestions' }));
    expect(setAdminSearch).toHaveBeenLastCalledWith({ tab: 'organizations', section: 'artists' });
  });

  it('hides the suggestions link when the organizer platform is off', () => {
    useAuthStore.setState({ user: { id: 'u1', isAdmin: true, organizerPlatform: false } as never });
    render(<AdminArtists />);
    expect(screen.queryByRole('button', { name: 'Open Artist suggestions' })).toBeNull();
  });
});

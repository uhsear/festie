import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import AdminCommandPalette from './AdminCommandPalette';

const setAdminSearch = vi.fn();
vi.mock('./useAdminSearch', () => ({ useAdminSearch: () => [{}, setAdminSearch] }));
const artistSearch = vi.fn();
vi.mock('./adminQueries', () => ({
  useAdminArtistSearch: (q: string) => ({ data: q ? artistSearch(q) : undefined }),
  useOrganizations: () => ({ data: [{ id: 'o1', name: 'Forbidden Events', kind: 'promoter', status: 'active' }] }),
  useOpenReports: () => ({
    data: { items: [{ id: 'r1', reportedUsername: 'forbidden_fan', reporterUsername: 'amy', crewName: 'Crew', reason: 'spam', details: '' }] },
  }),
  useAdminFestivals: () => ({
    data: [{ id: 'f1', name: 'Forbidden Kingdom', location: 'Orlando' }],
    isError: false,
  }),
  useAdminCrews: () => ({
    data: [{ id: 'c1', name: 'Forbidden Crew', inviteCode: 'ABC123', festivalName: 'Forbidden Kingdom' }],
    isError: false,
  }),
}));

const PLACEHOLDER = 'Find a festival, artist, organization, report, user, crew or invite code';

function openPalette() {
  render(<AdminCommandPalette />);
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
  return screen.getByPlaceholderText(PLACEHOLDER);
}

describe('AdminCommandPalette', () => {
  beforeEach(() => {
    setAdminSearch.mockReset();
    artistSearch.mockReset();
    artistSearch.mockReturnValue([{ id: 'a1', name: 'Forbidden Beat', label: '' }]);
  });

  it('opens on Ctrl+K and lists the invite-code crew first', () => {
    const input = openPalette();
    fireEvent.change(input, { target: { value: 'abc123' } });
    expect(screen.getAllByRole('option')[0]).toHaveTextContent('Forbidden Crew');
  });

  it('Arrow Down then Enter opens the crew target', () => {
    const input = openPalette();
    fireEvent.change(input, { target: { value: 'forbidden' } });
    // Festival draws first, so one Arrow Down lands on the crew.
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(setAdminSearch).toHaveBeenCalledWith({ tab: 'crews', q: 'Forbidden Crew' });
  });

  it('uses the invite code as the crew filter when it matched', () => {
    const input = openPalette();
    fireEvent.change(input, { target: { value: 'ABC123' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(setAdminSearch).toHaveBeenCalledWith({ tab: 'crews', q: 'ABC123' });
  });

  it('opens the Artists tab with the artist name as the query', async () => {
    const input = openPalette();
    fireEvent.change(input, { target: { value: 'a forbidden' } });
    expect(await screen.findByRole('option', { name: /Forbidden Beat/ })).toBeTruthy();
    expect(artistSearch).toHaveBeenCalledWith('forbidden');
    fireEvent.click(screen.getByRole('option', { name: /Forbidden Beat/ }));
    expect(setAdminSearch).toHaveBeenCalledWith({ tab: 'artists', q: 'Forbidden Beat' });
  });

  it('opens the Organizations tab from its group', () => {
    const input = openPalette();
    fireEvent.change(input, { target: { value: 'o forbidden' } });
    fireEvent.click(screen.getByRole('option', { name: /Forbidden Events/ }));
    expect(setAdminSearch).toHaveBeenLastCalledWith({ tab: 'organizations' });
  });

  it('opens the Reports tab from its group', () => {
    const input = openPalette();
    fireEvent.change(input, { target: { value: 'r forbidden' } });
    fireEvent.click(screen.getByRole('option', { name: /Report on forbidden_fan/ }));
    expect(setAdminSearch).toHaveBeenLastCalledWith({ tab: 'reports' });
  });

  it('names the search input for assistive technology, not only by its placeholder', () => {
    const input = openPalette();
    expect(input).toHaveAttribute('aria-label', PLACEHOLDER);
    expect(screen.getByRole('combobox', { name: PLACEHOLDER })).toBe(input);
  });

  it('Escape closes', () => {
    const input = openPalette();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByPlaceholderText(PLACEHOLDER)).toBeNull();
  });

  it('returns focus to the opener on Escape', async () => {
    render(
      <>
        <button type="button">Find</button>
        <AdminCommandPalette />
      </>,
    );
    const opener = screen.getByRole('button', { name: 'Find' });
    opener.focus();
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    fireEvent.keyDown(screen.getByPlaceholderText(PLACEHOLDER), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByPlaceholderText(PLACEHOLDER)).toBeNull());
    await waitFor(() => expect(opener).toHaveFocus());
  });
});

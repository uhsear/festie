import { describe, it, expect, vi, onTestFinished } from 'vitest';
import { render, screen } from '@testing-library/react';

const none = { currentFestival: null as unknown, currentProfile: null as unknown };
let festivalState = none;
vi.mock('@festie/shared', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@festie/shared')>()),
  useFestivalStore: (sel: (s: Record<string, unknown>) => unknown) => sel(festivalState),
}));

import UserMenuProfileCard from './UserMenuProfileCard';

describe('UserMenuProfileCard', () => {
  it('shows the display name and @handle, not the filler line', () => {
    render(<UserMenuProfileCard user={{ name: 'Asir K', username: 'asir' }} />);
    expect(screen.getByText('Asir K')).toBeInTheDocument();
    expect(screen.getByText('@asir')).toBeInTheDocument();
    expect(screen.queryByText('Account identity across every festival')).toBeNull();
    expect(screen.queryByText('Account')).toBeNull();
    expect(screen.queryByText('Admin')).toBeNull();
  });

  it.each([
    [{ picks: {} }, 'Demo Fest 2027, no picks yet'],
    [{ picks: { a: 'must' } }, 'Demo Fest 2027, 1 pick'],
    [{ picks: { a: 'must', b: 'want' } }, 'Demo Fest 2027, 2 picks'],
    [null, 'Demo Fest 2027, not joined'],
  ])('says the festival and the picks in one line (%j)', (currentProfile, line) => {
    festivalState = { currentFestival: { id: 'f1', name: 'Demo Fest 2027' }, currentProfile };
    onTestFinished(() => {
      festivalState = none;
    });
    render(<UserMenuProfileCard user={{ username: 'riley' }} />);
    expect(screen.getByText(line)).toBeInTheDocument();
  });
});

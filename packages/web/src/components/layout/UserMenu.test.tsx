import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const { mockNavigate, logout } = vi.hoisted(() => ({ mockNavigate: vi.fn(), logout: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => mockNavigate }));
vi.mock('@festie/shared', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@festie/shared')>()),
  useAuthStore: (selector: (s: { logout: typeof logout }) => unknown) => selector({ logout }),
}));
vi.mock('./UserMenuProfileCard', () => ({ default: () => null }));

import UserMenu from './UserMenu';

describe('UserMenu sign out', () => {
  it('asks before signing out, like Account > Sign out', async () => {
    render(<UserMenu user={{ id: 'u1', username: 'asir' }} />);
    fireEvent.click(screen.getByTestId('profile-badge'));
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(logout).not.toHaveBeenCalled();
    // The confirm dialog is its own chunk; the first import compiles it, which is slow on a loaded CI runner.
    const dialog = await screen.findByRole('dialog', {}, { timeout: 5000 });
    fireEvent.click(screen.getAllByRole('button', { name: 'Sign out' }).find((b) => dialog.contains(b))!);
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('gives the avatar trigger a pressed state', () => {
    render(<UserMenu user={{ id: 'u1', username: 'asir' }} />);
    expect(screen.getByTestId('profile-badge')).toHaveClass('press-scale');
  });

  it('keeps the menu dialog out of any role=button backdrop', () => {
    render(<UserMenu user={{ id: 'u1', username: 'asir' }} />);
    fireEvent.click(screen.getByTestId('profile-badge'));
    const dialog = screen.getByRole('dialog');
    expect(dialog.closest('[role="button"]')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  });
});

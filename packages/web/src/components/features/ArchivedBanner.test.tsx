import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ArchivedBanner from './ArchivedBanner';

const readOnly = vi.hoisted(() => ({ value: false }));
const mockPathname = vi.hoisted(() => ({ value: '/' }));
vi.mock('@festie/shared/hooks', () => ({ useFestivalReadOnly: () => readOnly.value }));
vi.mock('@tanstack/react-router', () => ({ useLocation: () => ({ pathname: mockPathname.value }) }));

describe('ArchivedBanner', () => {
  beforeEach(() => {
    mockPathname.value = '/';
  });

  it('hides on the Wrap but keeps the status region mounted', () => {
    readOnly.value = true;
    mockPathname.value = '/wrap';
    render(<ArchivedBanner />);
    expect(screen.queryByTestId('archived-banner')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('says nothing for an active festival', () => {
    readOnly.value = false;
    render(<ArchivedBanner />);
    expect(screen.queryByTestId('archived-banner')).toBeNull();
  });

  it('keeps an empty status region mounted so a switch to archived is announced', () => {
    readOnly.value = false;
    render(<ArchivedBanner />);
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('says in plain words that the festival has ended', () => {
    readOnly.value = true;
    render(<ArchivedBanner />);
    expect(screen.getByRole('status').textContent).toContain('This festival has ended');
  });

  it('shows the title only, then opens the detail on tap', () => {
    readOnly.value = true;
    render(<ArchivedBanner />);
    const toggle = screen.getByRole('button', { name: /This festival has ended/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle.className).toContain('min-h-11');
    expect(screen.queryByText(/look back at the lineup/)).toBeNull();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/look back at the lineup/)).toBeInTheDocument();
    fireEvent.click(toggle);
    expect(screen.queryByText(/look back at the lineup/)).toBeNull();
  });
});

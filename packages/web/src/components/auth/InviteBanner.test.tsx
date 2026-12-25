import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const h = vi.hoisted(() => ({ navigate: vi.fn(), selectFestival: vi.fn() }));
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => h.navigate }));
vi.mock('@festie/shared/stores', () => ({
  useFestivalStore: { getState: () => ({ selectFestival: h.selectFestival }) },
}));

const mockGet = vi.fn();
vi.mock('@festie/shared/services/api', () => ({
  api: { get: (...a: unknown[]) => mockGet(...a) },
  mapErrorToUserMessage: (_e: unknown, fallback: string) => fallback,
}));
const mockToast = vi.fn();
vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast: mockToast }) }));

import InviteBanner from './InviteBanner';

const preview = (over: { crewName: string; ownerName: string | null; memberCount: number }) => ({
  maxMembers: 30,
  spotsLeft: 30 - over.memberCount,
  festivalId: 'f1',
  festivalName: 'EDC Orlando',
  startDate: '2026-11-06',
  endDate: '2026-11-08',
  expiresAt: null,
  ...over,
});

describe('InviteBanner', () => {
  beforeEach(() => {
    mockGet.mockReset();
    h.navigate.mockReset();
    mockToast.mockReset();
    h.selectFestival.mockReset().mockResolvedValue(undefined);
    sessionStorage.clear();
    window.history.replaceState({}, '', '/');
  });

  it('renders nothing and fetches nothing without an invite code', () => {
    const { container } = render(<InviteBanner />);
    expect(container).toBeEmptyDOMElement();
    expect(mockGet).not.toHaveBeenCalled();
  });

  it('ignores a malformed code', () => {
    window.history.replaceState({}, '', '/?joinCrew=no%20way!');
    const { container } = render(<InviteBanner />);
    expect(container).toBeEmptyDOMElement();
    expect(mockGet).not.toHaveBeenCalled();
  });

  it('shows crew, festival, owner and spots left for a staged code, and does not say who invites', async () => {
    sessionStorage.setItem('fk.pendingJoinCrew', 'ABC123');
    mockGet.mockResolvedValue(preview({ crewName: 'Bass Gang', ownerName: 'DJ Dana', memberCount: 4 }));
    render(<InviteBanner />);
    expect(await screen.findByText('Bass Gang')).toBeInTheDocument();
    expect(screen.getByText('saved you a spot')).toBeInTheDocument();
    expect(screen.getByText('Led by DJ Dana')).toBeInTheDocument();
    expect(screen.getByText('Crew of 4, room for 26 more')).toBeInTheDocument();
    expect(screen.getByText(/EDC Orlando/)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/invites you/i);
    expect(mockGet).toHaveBeenCalledWith('/crews/join-preview/ABC123');
  });

  it('says that a full crew is full and saves no spot', async () => {
    sessionStorage.setItem('fk.pendingJoinCrew', 'ABC123');
    mockGet.mockResolvedValue(preview({ crewName: 'Bass Gang', ownerName: 'DJ Dana', memberCount: 30 }));
    render(<InviteBanner />);
    expect(await screen.findByText('Crew of 30, full')).toBeInTheDocument();
    expect(screen.getByText('This crew is full. Ask the owner to make room, or plan on your own.')).toBeInTheDocument();
    expect(screen.queryByText('saved you a spot')).not.toBeInTheDocument();
  });

  it('reserves space while the preview loads', async () => {
    sessionStorage.setItem('fk.pendingJoinCrew', 'ABC123');
    mockGet.mockReturnValue(new Promise(() => {}));
    render(<InviteBanner />);
    expect(await screen.findByTestId('invite-banner-loading')).toBeInTheDocument();
  });

  it('falls back to the ?joinCrew= param', async () => {
    window.history.replaceState({}, '', '/?joinCrew=XYZ789');
    mockGet.mockResolvedValue(preview({ crewName: 'Solo', ownerName: null, memberCount: 1 }));
    render(<InviteBanner />);
    expect(await screen.findByText('Solo')).toBeInTheDocument();
    expect(screen.getByText('Crew of 1, room for 29 more')).toBeInTheDocument();
  });

  it('explains an expired invite', async () => {
    sessionStorage.setItem('fk.pendingJoinCrew', 'OLD123');
    mockGet.mockRejectedValue({ status: 410 });
    render(<InviteBanner />);
    expect(await screen.findByText(/This invite has expired/)).toBeInTheDocument();
  });

  it('says it cannot check, not "expired", when the preview fails to load', async () => {
    sessionStorage.setItem('fk.pendingJoinCrew', 'NET123');
    mockGet.mockRejectedValue(new TypeError('Failed to fetch'));
    render(<InviteBanner />);
    expect(await screen.findByText(/Can't check this invite right now/)).toBeInTheDocument();
    expect(screen.queryByText(/expired/)).not.toBeInTheDocument();
  });

  it('gives a dead invite the failed colour, and one that it cannot check the waiting colour', async () => {
    sessionStorage.setItem('fk.pendingJoinCrew', 'OLD123');
    mockGet.mockRejectedValueOnce({ status: 410 });
    const dead = render(<InviteBanner />);
    expect((await screen.findByRole('alert')).querySelector('svg')).toHaveClass('text-text-danger');
    dead.unmount();
    mockGet.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    render(<InviteBanner />);
    expect((await screen.findByRole('alert')).querySelector('svg')).toHaveClass('text-accent-amber');
  });

  it('lets a guest look at the lineup first, keeping the staged code', async () => {
    sessionStorage.setItem('fk.pendingJoinCrew', 'ABC123');
    mockGet.mockResolvedValue(preview({ crewName: 'Bass Gang', ownerName: 'DJ Dana', memberCount: 4 }));
    render(<InviteBanner />);
    fireEvent.click(await screen.findByRole('button', { name: 'See the lineup first' }));
    await waitFor(() => expect(h.navigate).toHaveBeenCalledWith({ to: '/cards' }));
    expect(h.selectFestival).toHaveBeenCalledWith('f1');
    expect(sessionStorage.getItem('fk.pendingJoinCrew')).toBe('ABC123');
  });

  it('stays put and shows a toast when the lineup cannot be opened', async () => {
    sessionStorage.setItem('fk.pendingJoinCrew', 'ABC123');
    mockGet.mockResolvedValue(preview({ crewName: 'Bass Gang', ownerName: 'DJ Dana', memberCount: 4 }));
    h.selectFestival.mockRejectedValue(new Error('boom'));
    render(<InviteBanner />);
    fireEvent.click(await screen.findByRole('button', { name: 'See the lineup first' }));
    await waitFor(() => expect(mockToast).toHaveBeenCalledWith("Couldn't open that lineup. Try again.", 'error'));
    expect(h.navigate).not.toHaveBeenCalled();
  });

  it('wraps a long unbroken crew name', async () => {
    sessionStorage.setItem('fk.pendingJoinCrew', 'ABC123');
    mockGet.mockResolvedValue(preview({ crewName: 'X'.repeat(60), ownerName: null, memberCount: 4 }));
    render(<InviteBanner />);
    expect(await screen.findByText(/X{60}/)).toHaveClass('break-words');
  });

  it('has no lineup button when the crew has no festival', async () => {
    sessionStorage.setItem('fk.pendingJoinCrew', 'ABC123');
    mockGet.mockResolvedValue({ ...preview({ crewName: 'Bass Gang', ownerName: null, memberCount: 4 }), festivalId: null });
    render(<InviteBanner />);
    await screen.findByText('Bass Gang');
    expect(screen.queryByRole('button', { name: 'See the lineup first' })).not.toBeInTheDocument();
  });
});

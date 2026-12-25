import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { GUEST_PROMPT_COPY } from '@festie/shared/constants';

const navigate = vi.fn();
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }));

const ended = vi.hoisted(() => ({ value: false }));
vi.mock('@festie/shared/hooks', () => ({ useFestivalEnded: () => ended.value }));

import GuestPicksBanner from './GuestPicksBanner';

describe('GuestPicksBanner', () => {
  it('renders the shared copy', () => {
    render(<GuestPicksBanner pickCount={2} />);
    expect(screen.getByRole('region', { name: 'Save your picks' })).toBeInTheDocument();
    expect(screen.getByText(GUEST_PROMPT_COPY.guestPicks.title(2))).toBeInTheDocument();
    expect(screen.getByText(GUEST_PROMPT_COPY.guestPicks.body)).toBeInTheDocument();
  });

  it('offers no planning with a crew once the festival is over', () => {
    ended.value = true;
    render(<GuestPicksBanner pickCount={2} />);
    ended.value = false;
    expect(screen.getByText('Create a free account to keep them on every device.')).toBeInTheDocument();
    expect(screen.queryByText(/plan with your crew/)).toBeNull();
  });

  it('sends the buttons to /register and /login', () => {
    render(<GuestPicksBanner pickCount={2} />);
    fireEvent.click(screen.getByRole('button', { name: GUEST_PROMPT_COPY.guestPicks.cta }));
    expect(navigate).toHaveBeenCalledWith({ to: '/register', search: { next: '/picks' } });
    fireEvent.click(screen.getByRole('button', { name: GUEST_PROMPT_COPY.guestPicks.signIn }));
    expect(navigate).toHaveBeenCalledWith({ to: '/login', search: { next: '/picks' } });
  });
});

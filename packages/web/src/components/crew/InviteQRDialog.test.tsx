import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as sharedUtils from '@festie/shared/utils';
import InviteQRDialog from './InviteQRDialog';

describe('InviteQRDialog', () => {
  it('shows the code, the QR and the crew name when open', () => {
    render(<InviteQRDialog open onOpenChange={vi.fn()} crewName="Night Owls" code="AB12CD" />);
    expect(screen.getByRole('dialog', { name: 'Scan to join Night Owls' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'QR code to join Night Owls' })).toBeInTheDocument();
    expect(screen.getByTestId('invite-qr-code').querySelector('svg')).toBeInTheDocument();
    expect(screen.getByText('AB12CD')).toBeInTheDocument();
  });

  it('has the code spoken sign by sign, and copied without the gap', () => {
    render(<InviteQRDialog open onOpenChange={vi.fn()} crewName="Night Owls" code="AB12CD" />);
    expect(screen.getByText('Invite code A B 1 2 C D')).toBeInTheDocument();
    const shown = screen.getByText('AB12CD');
    expect(shown).toHaveAttribute('aria-hidden', 'true');
    expect(shown.textContent).toBe('AB12CD');
  });

  it('encodes the join URL for the code and current origin', () => {
    const spy = vi.spyOn(sharedUtils, 'buildJoinUrl');
    render(<InviteQRDialog open onOpenChange={vi.fn()} crewName="Night Owls" code="AB12CD" />);
    expect(spy).toHaveBeenCalledWith('AB12CD', window.location.origin);
  });

  it('keeps a 4 module quiet zone and lets the code shrink to a 320 px screen', () => {
    render(<InviteQRDialog open onOpenChange={vi.fn()} crewName="Night Owls" code="AB12CD" />);
    const svg = screen.getByTestId('invite-qr-code').querySelector('svg')!;
    // The second path draws the modules; the first finder pattern starts after the margin.
    expect(svg.querySelectorAll('path')[1]!.getAttribute('d')).toMatch(/^M4[ ,]4\D/);
    expect(svg).toHaveClass('w-full', 'h-auto');
  });

  // jsdom has no layout: tests/e2e/surfaces-fit.spec.ts measures it.
  it('limits the code by the width and the height of the window', () => {
    render(<InviteQRDialog open onOpenChange={vi.fn()} crewName="Night Owls" code="AB12CD" />);
    expect(screen.getByTestId('invite-qr-code')).toHaveClass('mx-auto', 'w-full', 'max-w-[min(400px,calc(100dvh-8rem))]');
  });

  it('renders nothing when closed', () => {
    render(<InviteQRDialog open={false} onOpenChange={vi.fn()} crewName="Night Owls" code="AB12CD" />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('asks to close from the Close button', async () => {
    const onOpenChange = vi.fn();
    render(<InviteQRDialog open onOpenChange={onOpenChange} crewName="Night Owls" code="AB12CD" />);
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

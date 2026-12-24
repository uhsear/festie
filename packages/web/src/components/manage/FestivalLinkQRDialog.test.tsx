import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import FestivalLinkQRDialog from './FestivalLinkQRDialog';

const capture = vi.hoisted(() => vi.fn());
vi.mock('../../lib/shareImage', () => ({ captureAndShareImage: capture }));

describe('FestivalLinkQRDialog', () => {
  it('shows the public link and a QR image named for it', () => {
    render(<FestivalLinkQRDialog open onOpenChange={() => {}} festivalName="Fest" link="https://festie.us/f/fest" />);
    expect(screen.getByRole('img', { name: 'QR code for https://festie.us/f/fest' })).toBeInTheDocument();
    expect(screen.getByText('https://festie.us/f/fest')).toBeInTheDocument();
    expect(screen.getByText('QR code for Fest')).toBeInTheDocument();
  });

  it('keeps a 4 module quiet zone and lets the code shrink to a 320 px screen', () => {
    render(<FestivalLinkQRDialog open onOpenChange={() => {}} festivalName="Fest" link="https://festie.us/f/fest" />);
    const svg = screen.getByTestId('festival-link-qr').querySelector('svg')!;
    expect(svg.querySelectorAll('path')[1]!.getAttribute('d')).toMatch(/^M4[ ,]4\D/);
    expect(svg).toHaveClass('w-full', 'h-auto');
  });

  it('saves a poster that carries the address as text, drawn only on tap', async () => {
    let poster = '';
    capture.mockImplementation(async (el: HTMLElement) => {
      poster = el.textContent ?? '';
      return 'downloaded';
    });
    render(<FestivalLinkQRDialog open onOpenChange={() => {}} festivalName="Fest" dates="Nov 6 – 8" link="https://festie.us/f/fest" />);
    expect(screen.queryByText('Scan for the lineup')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save poster' }));
    expect(poster).toContain('festie.us/f/fest');
    expect(poster).toContain('Nov 6 – 8');
    expect(capture).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ width: 1240, height: 1754, backgroundColor: '#ffffff' }));
    expect(screen.queryByText('Scan for the lineup')).not.toBeInTheDocument();
  });

  it('says so when the poster cannot be made', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    capture.mockRejectedValue(new Error('Capture failed'));
    render(<FestivalLinkQRDialog open onOpenChange={() => {}} festivalName="Fest" link="https://festie.us/f/fest" />);
    await userEvent.click(screen.getByRole('button', { name: 'Save poster' }));
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't make the poster");
  });

  it('renders nothing while closed', () => {
    render(<FestivalLinkQRDialog open={false} onOpenChange={() => {}} festivalName="Fest" link="https://festie.us/f/fest" />);
    expect(screen.queryByTestId('festival-link-qr')).not.toBeInTheDocument();
  });
});

import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CrewMeetingPoint } from '@festie/shared/types';
import PastMeetingPointCard from './PastMeetingPointCard';

const point = { id: 'm1', crew_id: 'c1', created_by: 'u1', label: 'Gate', location: 'North', type: 'during', meet_at: null, stage_reference: null } as CrewMeetingPoint;

describe('PastMeetingPointCard', () => {
  it('shows a finished one-off point with no Directions', () => {
    render(<PastMeetingPointCard point={point} onDirections={vi.fn()} />);
    expect(screen.getByText('Gate')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Directions/ })).not.toBeInTheDocument();
  });

  it('keeps Directions on a daily point and opens them', async () => {
    const onDirections = vi.fn();
    const daily = { ...point, recurs_daily: true } as CrewMeetingPoint;
    render(<PastMeetingPointCard point={daily} onDirections={onDirections} />);
    expect(screen.getByText('Gate')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Directions to Gate (opens in a new tab)' }));
    expect(onDirections).toHaveBeenCalledWith(daily);
  });

  it('shows when the point was, so two points with one name can be told apart', () => {
    const timed = { ...point, meet_at: '2026-07-04T19:00:00.000Z' } as CrewMeetingPoint;
    render(<PastMeetingPointCard point={timed} festivalTimeZone="America/New_York" onDirections={vi.fn()} />);
    expect(screen.getByText(/^Was Sat 3:00 PM$/)).toBeInTheDocument();
  });
});

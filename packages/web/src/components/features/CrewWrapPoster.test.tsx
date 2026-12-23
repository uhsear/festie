import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import CrewWrapPoster, { type CrewWrapData } from './CrewWrapPoster';

const wrap: CrewWrapData = {
  crewId: 'c1',
  festivalId: 'f1',
  memberCount: 3,
  members: [],
  topOverlap: null,
  overlapMatrix: [],
  setsSeenTogether: [{ setId: 's1', artist: 'HAYLA', count: 2 }],
  totalSplit: 0,
  biggestSpender: null,
  currency: 'USD',
  perMember: [],
};

describe('CrewWrapPoster', () => {
  it('names a lone loved set once, with no empty list under it when money is off', () => {
    render(<CrewWrapPoster crewName="Sunset" festivalName="Fest" wrap={wrap} showMoney={false} />);
    expect(screen.getByText('HAYLA')).toBeInTheDocument();
    expect(screen.queryByText('Sets you loved together')).toBeNull();
    expect(screen.queryByText(/No sets two of you/)).toBeNull();
  });
});

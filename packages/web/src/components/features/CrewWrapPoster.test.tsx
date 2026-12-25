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
    expect(screen.getByText('set loved together')).toBeInTheDocument();
    expect(screen.queryByText('Sets you loved together')).toBeNull();
    expect(screen.queryByText(/No sets two of you/)).toBeNull();
  });

  it('puts the crew name on the flag and one count per row, with the dates', () => {
    const three = ['HAYLA', 'Kaskade', 'Meduza'].map((artist, i) => ({ setId: `s${i}`, artist, count: 3 - (i > 0 ? 1 : 0) }));
    render(<CrewWrapPoster crewName="Sunset" festivalName="Fest" wrap={{ ...wrap, setsSeenTogether: three }} showMoney={false} byline="Jan 23–24, 2027" />);
    expect(screen.getByText('Sunset')).toBeInTheDocument();
    expect(screen.getByText('Fest · Jan 23–24, 2027')).toBeInTheDocument();
    expect(screen.getAllByText('sets loved together')).toHaveLength(1);
    expect(screen.getByText('3 of 3')).toBeInTheDocument();
    expect(screen.getAllByText('2 of 3')).toHaveLength(2);
    expect(screen.queryByText(/rated it highly/)).toBeNull();
  });

  it('shows the split and the biggest spender only when money is on', () => {
    const name = 'Sam with a name that is much longer than one line of the poster';
    const paid = { ...wrap, totalSplit: 123.45, biggestSpender: { userId: 'u', name, amount: 99.5 } };
    const { container, rerender } = render(<CrewWrapPoster crewName="Sunset" festivalName="Fest" wrap={paid} showMoney={false} />);
    expect(container.textContent).not.toMatch(/\$|Sam|split|paid|99|123/);
    rerender(<CrewWrapPoster crewName="Sunset" festivalName="Fest" wrap={paid} showMoney />);
    expect(screen.getByText('$123.45 split')).toBeInTheDocument();
    // A long name is cut and the words after it are not.
    expect(screen.getByText(/^Sam with .*… paid the most$/)).toBeInTheDocument();
    rerender(<CrewWrapPoster crewName="Sunset" festivalName="Fest" wrap={{ ...paid, biggestSpender: { userId: 'u', name: 'Sam', amount: 99.5 } }} showMoney />);
    expect(screen.getByText('$123.45 split · Sam paid the most')).toBeInTheDocument();
  });
});

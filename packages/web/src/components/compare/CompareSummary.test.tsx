import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import CompareSummary from './CompareSummary';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, className }: { children: React.ReactNode; to: string; className?: string }) => (
    <a href={to} className={className}>{children}</a>
  ),
}));

const columns = [
  { profileId: 'p1', name: 'Alice', isMe: true, color: 'rgb(1, 2, 3)' },
  { profileId: 'p2', name: 'Bob', isMe: false, color: 'rgb(4, 5, 6)' },
];
const TZ = 'UTC';
const at = (h: number, m = 0) => Date.UTC(2026, 5, 6, h, m);
const set = (id: string, artist: string) => ({ id, artist }) as never;

describe('CompareSummary', () => {
  it('lists one key item per column, with "You" for the current user', () => {
    render(<CompareSummary columns={columns} freeTogether={[]} split={[]} together={[]} timeZone={TZ} />);
    const items = within(screen.getByRole('list', { name: 'Crew colour key' })).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('You');
    expect(items[1]).toHaveTextContent('Bob');
  });

  it('formats free-together chips', () => {
    render(
      <CompareSummary
        columns={columns}
        freeTogether={[
          { startMs: at(18), endMs: at(19), minutes: 60 },
          { startMs: at(20), endMs: at(21, 30), minutes: 90 },
        ]}
        split={[]}
        together={[]}
        timeZone={TZ}
      />,
    );
    expect(screen.getByText('Free together')).toBeInTheDocument();
    expect(screen.getByText('Nobody in the crew has a pick then.')).toBeInTheDocument();
    expect(screen.getByText(/6:00 PM – 7:00 PM · 1 h/)).toBeInTheDocument();
    expect(screen.getByText(/8:00 PM – 9:30 PM · 1 h 30 min/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add meeting point' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add meeting point' })).toHaveClass('text-text-primary');
  });

  it('hides the free-together strip when there are no slots', () => {
    render(<CompareSummary columns={columns} freeTogether={[]} split={[]} together={[]} timeZone={TZ} />);
    expect(screen.queryByText('Free together')).not.toBeInTheDocument();
    expect(screen.queryByText('Split')).not.toBeInTheDocument();
    expect(screen.queryByText('Together')).not.toBeInTheDocument();
  });

  it('shows who goes where in a split, and the together sets', () => {
    render(
      <CompareSummary
        columns={columns}
        freeTogether={[]}
        split={[
          {
            startMs: at(20),
            endMs: at(21, 30),
            sides: [
              { set: set('a', 'Ana Set'), memberIds: ['p1'] },
              { set: set('b', 'Bea Set'), memberIds: ['p2'] },
            ],
          },
        ]}
        together={[{ set: set('c', 'Cal Set'), startMs: at(22), memberIds: ['p1', 'p2'] }]}
        timeZone={TZ}
      />,
    );
    expect(screen.getByText('8:00 PM – 9:30 PM')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open Ana Set' }).closest('li')).toHaveTextContent('Ana Set: You');
    expect(screen.getByRole('button', { name: 'Open Bea Set' }).closest('li')).toHaveTextContent('Bea Set: Bob');
    expect(screen.getByText('Together')).toBeInTheDocument();
    expect(screen.getByText(/10:00 PM · You, Bob/)).toBeInTheDocument();
  });

  it('caps a long together list at 3 and expands on request', () => {
    const together = Array.from({ length: 5 }, (_, i) => ({ set: set(`s${i}`, `Act ${i}`), startMs: at(12 + i), memberIds: ['p1'] }));
    render(<CompareSummary columns={columns} freeTogether={[]} split={[]} together={together} timeZone={TZ} />);
    expect(screen.getAllByRole('button', { name: /^Open Act/ })).toHaveLength(3);
    const toggle = screen.getByRole('button', { name: 'Show all 5 sets' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(screen.getAllByRole('button', { name: /^Open Act/ })).toHaveLength(5);
    expect(screen.getByRole('button', { name: 'Show fewer sets' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('shows no disclosure for a short list', () => {
    const together = [{ set: set('c', 'Cal Set'), startMs: at(22), memberIds: ['p1'] }];
    render(<CompareSummary columns={columns} freeTogether={[]} split={[]} together={together} timeZone={TZ} />);
    expect(screen.queryByRole('button', { name: /Show/ })).not.toBeInTheDocument();
  });
});

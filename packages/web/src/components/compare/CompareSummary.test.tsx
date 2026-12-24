import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import CompareSummary from './CompareSummary';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, className }: { children: React.ReactNode; to: string; className?: string }) => (
    <a href={to} className={className}>{children}</a>
  ),
}));

const readOnly = vi.hoisted(() => ({ value: false }));
vi.mock('@festie/shared/hooks', () => ({ useFestivalReadOnly: () => readOnly.value }));

const columns = [
  { profileId: 'p1', name: 'Alice', isMe: true, color: 'rgb(1, 2, 3)' },
  { profileId: 'p2', name: 'Bob', isMe: false, color: 'rgb(4, 5, 6)' },
];
const TZ = 'UTC';
const at = (h: number, m = 0) => Date.UTC(2026, 5, 6, h, m);
const set = (id: string, artist: string) => ({ id, artist }) as never;
const openSummary = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('CompareSummary', () => {
  beforeEach(() => {
    readOnly.value = false;
  });

  it('keeps the free times but offers no meeting point on an archived festival', () => {
    readOnly.value = true;
    render(
      <CompareSummary columns={columns} freeTogether={[{ startMs: at(18), endMs: at(19), minutes: 60 }]} together={[]} timeZone={TZ} />,
    );
    fireEvent.click(screen.getByRole('button', { expanded: false }));
    expect(screen.getByText(/6:00 PM – 7:00 PM · 1 h/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Add meeting point' })).toBeNull();
  });

  it('lists one key item per column, with "You" for the current user', () => {
    render(<CompareSummary columns={columns} freeTogether={[]} together={[]} timeZone={TZ} />);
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
        together={[]}
        timeZone={TZ}
      />,
    );
    openSummary('Free times');
    expect(screen.getByRole('heading', { name: 'Everyone free' })).toBeInTheDocument();
    expect(screen.getByText('Nobody in the crew has a pick then.')).toBeInTheDocument();
    expect(screen.getByText(/6:00 PM – 7:00 PM · 1 h/)).toBeInTheDocument();
    expect(screen.getByText(/8:00 PM – 9:30 PM · 1 h 30 min/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add meeting point' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add meeting point' })).toHaveClass('text-text-primary');
  });

  it('shows only the colour key when both lists are empty', () => {
    render(<CompareSummary columns={columns} freeTogether={[]} together={[]} timeZone={TZ} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });

  it('keeps the lists closed behind one button, under the colour key', () => {
    render(
      <CompareSummary
        columns={columns}
        freeTogether={[{ startMs: at(18), endMs: at(19), minutes: 60 }]}
        together={[{ set: set('c', 'Cal Set'), startMs: at(22), memberIds: ['p1', 'p2'] }]}
        timeZone={TZ}
      />,
    );
    const toggle = screen.getByRole('button', { name: 'Free times and sets together' });
    expect(screen.getByRole('list', { name: 'Crew colour key' })).toBeInTheDocument();
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Everyone free')).not.toBeInTheDocument();
    expect(screen.queryByText('Sets together')).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('heading', { name: 'Everyone free' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Sets together' })).toBeInTheDocument();
    fireEvent.click(toggle);
    expect(screen.queryByText('Everyone free')).not.toBeInTheDocument();
  });

  it('shows the together sets', () => {
    render(
      <CompareSummary
        columns={columns}
        freeTogether={[]}
        together={[{ set: set('c', 'Cal Set'), startMs: at(22), memberIds: ['p1', 'p2'] }]}
        timeZone={TZ}
      />,
    );
    openSummary('Sets together');
    expect(screen.getByRole('heading', { level: 3, name: 'Sets together' })).toBeInTheDocument();
    expect(screen.getByText(/10:00 PM · You, Bob/)).toBeInTheDocument();
  });

  it('caps a long together list at 3 and expands on request', () => {
    const together = Array.from({ length: 5 }, (_, i) => ({ set: set(`s${i}`, `Act ${i}`), startMs: at(12 + i), memberIds: ['p1'] }));
    render(<CompareSummary columns={columns} freeTogether={[]} together={together} timeZone={TZ} />);
    openSummary('Sets together');
    expect(screen.getAllByRole('button', { name: /^Open Act/ })).toHaveLength(3);
    const toggle = screen.getByRole('button', { name: 'Show all 5 sets' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(screen.getAllByRole('button', { name: /^Open Act/ })).toHaveLength(5);
    expect(screen.getByRole('button', { name: 'Show fewer sets' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('shows no disclosure for a short list', () => {
    const together = [{ set: set('c', 'Cal Set'), startMs: at(22), memberIds: ['p1'] }];
    render(<CompareSummary columns={columns} freeTogether={[]} together={together} timeZone={TZ} />);
    openSummary('Sets together');
    expect(screen.queryByRole('button', { name: /Show/ })).not.toBeInTheDocument();
  });
});

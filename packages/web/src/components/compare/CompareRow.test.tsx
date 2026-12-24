import { PRIORITY_SYMBOLS } from '@festie/shared/constants';
import { describe, it, expect } from 'vitest';
import { makeFestivalSet } from '@festie/shared/test-fixtures/festivalSet';
import { render, screen, fireEvent } from '@testing-library/react';
import { vi } from 'vitest';
import CompareRow from './CompareRow';
import type { FestivalSet, Priority } from '@festie/shared/types';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, params, ...rest }: { children: React.ReactNode; to: string; params?: { setId: string } }) => (
    <a href={to.replace('$setId', params?.setId ?? '')} {...rest}>
      {children}
    </a>
  ),
}));

function makeSet(overrides: Partial<FestivalSet> = {}): FestivalSet {
  return makeFestivalSet({ artist: 'Daft Punk', ...overrides });
}

function renderInTable(ui: React.ReactElement) {
  return render(
    <table>
      <tbody>{ui}</tbody>
    </table>,
  );
}

describe('CompareRow', () => {
  const defaultProps = {
    set: makeSet(),
    mine: 'must' as Priority,
    picks: { me: 'must' as Priority | undefined, other: undefined as Priority | undefined },
    topPriority: 'must' as Priority,
    columns: [
      { id: 'me', isMe: true },
      { id: 'other', isMe: false },
    ],
    stageColor: '#ff3366',
    stageName: 'Main Stage',
    isConsensus: false,
  };

  it('renders the artist name', () => {
    renderInTable(<CompareRow {...defaultProps} />);
    expect(screen.getByText('Daft Punk')).toBeInTheDocument();
  });

  it('renders the stage name', () => {
    renderInTable(<CompareRow {...defaultProps} />);
    expect(screen.getByText('Main Stage')).toBeInTheDocument();
  });

  it('renders time range', () => {
    renderInTable(<CompareRow {...defaultProps} />);
    // 14:00 to 15:00, in the form every set row shows.
    expect(screen.getByText(/^2–3 PM/)).toBeInTheDocument();
  });

  it('shows "N of M picked" with the crew overlap count, not an amber badge', () => {
    renderInTable(
      <CompareRow {...defaultProps} picks={{ me: 'must', other: 'want-to-see' }} isConsensus />,
    );
    const badge = screen.getByTestId('compare-picked-count');
    expect(badge).toHaveTextContent('2 of 2 picked');
    expect(badge.className).toContain('text-accent-aqua');
    expect(badge.className).not.toContain('amber');
  });

  it('names the row header from its content, so time and stage are announced', () => {
    renderInTable(<CompareRow {...defaultProps} />);
    const header = screen.getByRole('rowheader');
    expect(header).not.toHaveAttribute('aria-labelledby');
    expect(header).toHaveTextContent(/Daft Punk/);
    expect(header).toHaveTextContent(/2–3 PM/);
  });

  it('keeps a lone pick neutral', () => {
    renderInTable(<CompareRow {...defaultProps} isConsensus={false} />);
    const badge = screen.getByTestId('compare-picked-count');
    expect(badge).toHaveTextContent('1 of 2 picked');
    expect(badge.className).toContain('text-text-muted');
  });

  it('renders my pick in the first column', () => {
    renderInTable(<CompareRow {...defaultProps} />);
    expect(screen.getByText('Must')).toBeInTheDocument();
  });

  it('renders a dash when other user has no pick', () => {
    renderInTable(<CompareRow {...defaultProps} />);
    // The "other" column has no match in others array
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('renders other user pick when present', () => {
    renderInTable(<CompareRow {...defaultProps} picks={{ me: 'must', other: 'maybe' }} />);
    expect(screen.getByText('Maybe')).toBeInTheDocument();
  });

  it('shows the stage name in the stage color', () => {
    // The stage cue is the stage-colored name (the old left-stripe was an AI
    // tell and was removed). jsdom normalizes hex to rgb.
    renderInTable(<CompareRow {...defaultProps} />);
    const stageEl = screen.getByText('Main Stage');
    expect(stageEl.style.color).toBe('rgb(255, 51, 102)');
  });

  it('links the artist to the set page', () => {
    renderInTable(<CompareRow {...defaultProps} />);
    expect(screen.getByRole('link', { name: /open Daft Punk set$/ })).toHaveAttribute('href', '/set/set-1');
  });

  it('shows both names for a B2B set', () => {
    renderInTable(<CompareRow {...defaultProps} set={makeSet({ artist: 'A b2b B', artists: [{ name: 'A' }, { name: 'B' }] } as unknown as Partial<FestivalSet>)} />);
    expect(screen.getByRole('button', { name: 'Open A' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open B' })).toBeInTheDocument();
  });

  // jsdom has no layout, so this pins the class that keeps the line clamp from cutting off the focus ring.
  it('lifts the line clamp while an artist name has keyboard focus', () => {
    renderInTable(<CompareRow {...defaultProps} />);
    expect(screen.getByRole('button', { name: 'Open Daft Punk' }).parentElement).toHaveClass(
      'lg:has-focus-visible:line-clamp-none',
    );
  });

  it('offers Add in my cell when I have no pick, and calls onAdd with the top priority', () => {
    const onAdd = vi.fn();
    renderInTable(
      <CompareRow
        {...defaultProps}
        mine={undefined}
        picks={{ me: undefined, other: 'want-to-see' }}
        topPriority="want-to-see"
        onAdd={onAdd}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: `Add Daft Punk as ${PRIORITY_SYMBOLS['want-to-see'].label}` }));
    expect(onAdd).toHaveBeenCalledWith('set-1', 'want-to-see');
  });

  it('shows TBA for a set with no start time', () => {
    renderInTable(<CompareRow {...defaultProps} set={makeSet({ startTime: '', endTime: '' })} />);
    expect(screen.getByRole('link', { name: /TBA/ })).toBeInTheDocument();
  });

  it('shows the start alone for a set with no end time', () => {
    renderInTable(<CompareRow {...defaultProps} set={makeSet({ startTime: '21:00', endTime: '' })} />);
    expect(screen.getByRole('link', { name: /^9:00 PM, open/ })).toBeInTheDocument();
  });

  it('names the link with both times in full', () => {
    renderInTable(<CompareRow {...defaultProps} />);
    expect(screen.getByRole('link', { name: '2:00 PM to 3:00 PM, open Daft Punk set' })).toBeInTheDocument();
  });
});

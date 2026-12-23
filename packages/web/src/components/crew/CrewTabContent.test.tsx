import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children, ...rest }: { to: string; children: React.ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));
const h = vi.hoisted(() => ({ crew: null as { id: string } | null, hub: {} as Record<string, unknown>, hubCalls: vi.fn() }));
vi.mock('@festie/shared/hooks', () => ({
  useCurrentFestivalCrew: () => h.crew,
  useCrewHub: () => {
    h.hubCalls();
    return h.hub;
  },
}));
vi.mock('./MembersTab', () => ({ default: () => null }));
vi.mock('./MeetingPointsTab', () => ({ default: () => <div data-testid="meeting-points" /> }));
vi.mock('./PollsTab', () => ({ default: () => <button type="button">Create poll</button> }));
vi.mock('./PackingTab', () => ({ default: () => null }));
vi.mock('./RidesTab', () => ({ default: () => null }));
vi.mock('./ExpensesTab', () => ({ default: () => null }));
vi.mock('./ActivityTab', () => ({ default: () => null }));

import CrewTabContent from './CrewTabContent';

const props = {
  crewId: 'c1',
  currentUserId: 'u1',
  isOwner: true,
  isAdmin: false,
  adminAddBusy: false,
  members: [],
  onForceAdd: vi.fn(),
  onTransferOwnership: vi.fn(),
};

describe('CrewTabContent Plan tab', () => {
  it('shows the two page links as quiet navigation rows, leaving Create poll the one filled action', () => {
    render(<CrewTabContent {...props} tab="plan" />);
    for (const name of ['Crew plan', 'Compare schedules']) {
      const link = screen.getByRole('link', { name });
      expect(link).toHaveClass('bg-bg-card', 'border', 'min-h-11');
      expect(link.className).not.toMatch(/bg-accent-aqua(?!\/)/);
    }
  });

  it('gives both rows the same shape so their edges line up', () => {
    render(<CrewTabContent {...props} tab="plan" />);
    expect(screen.getByRole('link', { name: 'Crew plan' }).className).toBe(
      screen.getByRole('link', { name: 'Compare schedules' }).className,
    );
  });
});

describe('CrewTabContent Plan tab on an archived festival', () => {
  const set = { id: 's1', artist: 'Disclosure' };
  beforeEach(() => {
    h.crew = { id: 'c1' };
    h.hub = { isPast: true, memberCount: 2, howWeDid: [{ set, count: 2, total: 2 }] };
    h.hubCalls.mockClear();
  });

  it('leads with the top picks and the Wrap link in place of the Crew plan row', () => {
    render(<CrewTabContent {...props} tab="plan" readOnly />);
    expect(screen.getByRole('heading', { level: 3, name: "Your crew's top picks" })).toBeInTheDocument();
    expect(screen.getByText('2 of you picked it')).toBeInTheDocument();
    const wrap = screen.getByRole('link', { name: 'See your Festival Wrap' });
    const compare = screen.getByRole('link', { name: 'Compare schedules' });
    expect(wrap.compareDocumentPosition(compare) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Crew plan' })).not.toBeInTheDocument();
  });

  it('says so when the crew had no picks in common', () => {
    h.hub = { isPast: true, memberCount: 2, howWeDid: [] };
    render(<CrewTabContent {...props} tab="plan" readOnly />);
    expect(screen.getByText('Your crew had no picks in common at this festival.')).toBeInTheDocument();
  });

  it.each([
    ['a crew of one', { isPast: true, memberCount: 1, howWeDid: [] }],
    ['a festival that is not over', { isPast: false, memberCount: 2, howWeDid: [] }],
  ])('keeps the Crew plan row for %s', (_name, hub) => {
    h.hub = hub;
    render(<CrewTabContent {...props} tab="plan" readOnly />);
    expect(within(screen.getByRole('tabpanel')).getByRole('link', { name: 'Crew plan' })).toBeInTheDocument();
    expect(screen.queryByText("Your crew's top picks")).not.toBeInTheDocument();
  });

  it('never reads the hub for a crew of another festival, or while the festival is live', () => {
    h.crew = null;
    const { unmount } = render(<CrewTabContent {...props} tab="plan" readOnly />);
    expect(screen.getByRole('link', { name: 'Crew plan' })).toBeInTheDocument();
    unmount();
    h.crew = { id: 'c1' };
    render(<CrewTabContent {...props} tab="plan" />);
    expect(screen.getByRole('link', { name: 'Crew plan' })).toBeInTheDocument();
    expect(h.hubCalls).not.toHaveBeenCalled();
  });
});

describe('CrewTabContent Find tab', () => {
  it('renders the lead rows above the meeting points', () => {
    render(<CrewTabContent {...props} tab="find" findLead={<div data-testid="lead" />} />);
    const lead = screen.getByTestId('lead');
    expect(lead.compareDocumentPosition(screen.getByTestId('meeting-points')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

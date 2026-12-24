import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useCrewStore } from '@festie/shared/stores/crewStore';
import { useFestivalStore } from '@festie/shared/stores';
import MembersTab, { type MembersTabProps } from './MembersTab';

vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast: vi.fn() }) }));

// Avatar depends on @festie/shared helpers — mock the module so tests
// don't need the full shared package wiring.
vi.mock('@festie/shared', () => ({
  getAvatarColor: () => '#888',
  getInitials: (name: string) => name.charAt(0).toUpperCase(),
  normalizeIdentityName: (name: string) => name,
}));

function makeProps(overrides: Partial<MembersTabProps> = {}): MembersTabProps {
  return {
    members: [
      { userId: 'u1', name: 'Alice', username: 'alice', role: 'owner' as const },
      { userId: 'u2', name: 'Bob', username: 'bob', role: 'member' as const },
      { userId: 'u3', name: 'Charlie', username: 'charlie' },
    ],
    ownerId: 'u1',
    isAdmin: false,
    adminAddBusy: false,
    onForceAdd: vi.fn(),
    isOwner: false,
    currentUserId: 'u2',
    onTransferOwnership: vi.fn(),
    ...overrides,
  };
}

describe('MembersTab', () => {
  it('renders all member names', () => {
    render(<MembersTab {...makeProps()} />);
    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.getByText('Bob')).toBeInTheDocument();
    expect(screen.getByText('(you)')).toBeInTheDocument();
    expect(screen.getByText('Charlie')).toBeInTheDocument();
  });

  it('shows owner badge for members with role "owner"', () => {
    render(<MembersTab {...makeProps()} />);
    const ownerBadges = screen.getAllByText(/Owner/);
    expect(ownerBadges.length).toBeGreaterThanOrEqual(1);
  });

  it('keeps every member row one height, with the Owner role as a trailing chip', () => {
    const { container } = render(<MembersTab {...makeProps()} />);
    const rows = container.querySelectorAll('.crew-member-row');
    expect(rows).toHaveLength(3);
    for (const row of rows) expect(row).toHaveClass('min-h-14');
    const chip = screen.getByText(/Owner/);
    expect(chip.closest('.crew-member-row')).toBe(rows[0]);
    expect(chip).toHaveClass('rounded-full', 'shrink-0');
    expect(chip.parentElement).toBe(rows[0]);
  });

  it('wraps Manage and the safety menu together, so neither drops to a new line alone', () => {
    useCrewStore.setState({ activeCrew: { id: 'c1' } as never });
    const { container } = render(<MembersTab {...makeProps({ isOwner: true, currentUserId: 'u1' })} />);
    const rows = container.querySelectorAll('.crew-member-row');
    const actions = screen.getByRole('button', { name: 'Manage Bob' }).parentElement!;
    expect(actions.parentElement).toBe(rows[1]);
    expect(actions).toContainElement(rows[1]!.querySelector<HTMLElement>('[aria-haspopup="menu"]'));
    expect(actions).toHaveClass('ml-auto', 'shrink-0');
    // The signed-in user's own row has no actions, so no empty group adds a gap: avatar, name, Owner chip.
    expect(rows[0]!.children).toHaveLength(3);
  });

  it('lists the people before the Your days card', () => {
    useFestivalStore.setState({ currentFestival: { id: 'f1' } as never, days: [{ id: 'd0', festivalId: 'f1', date: '2026-11-06', label: 'Friday' }] as never });
    useCrewStore.setState({ activeCrew: { id: 'c1', festivalId: 'f1' } as never, crewDays: [] } as never);
    render(<MembersTab {...makeProps()} />);
    const lastMember = screen.getByText('Charlie');
    const days = screen.getByRole('heading', { name: 'Which days are you going?' });
    expect(lastMember.compareDocumentPosition(days) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each([
    [false, 'Fri, going'],
    [true, 'Fri, went'],
  ])('reads a day answer in the right tense (ended: %s)', (readOnly, text) => {
    useFestivalStore.setState({ currentFestival: { id: 'f1' } as never, days: [{ id: 'd0', festivalId: 'f1', date: '2026-11-06', label: 'Friday' }] as never });
    useCrewStore.setState({
      activeCrew: { id: 'c1', festivalId: 'f1' } as never,
      crewDays: [{ userId: 'u3', dayIndex: 0, answer: 'going' }],
    } as never);
    render(<MembersTab {...makeProps({ readOnly })} />);
    expect(within(screen.getByRole('list', { name: 'Charlie' })).getByRole('listitem')).toHaveTextContent(text);
  });

  it('asks for no days once the festival is over, and reads the answers in the past tense', () => {
    useFestivalStore.setState({ currentFestival: { id: 'f1' } as never, days: [{ id: 'd0', festivalId: 'f1', date: '2026-11-06', label: 'Friday' }] as never });
    useCrewStore.setState({
      activeCrew: { id: 'c1', festivalId: 'f1' } as never,
      crewDays: [{ userId: 'u3', dayIndex: 0, answer: 'going' }],
    } as never);
    render(<MembersTab {...makeProps({ ended: true })} />);
    expect(screen.queryByRole('heading', { name: 'Which days are you going?' })).not.toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Charlie' })).getByRole('listitem')).toHaveTextContent('Fri, went');
  });

  it('shows owner badge for member matching ownerId even without role', () => {
    const members = [
      { userId: 'u1', name: 'Alice', username: 'alice' }, // no role set
    ];
    render(<MembersTab {...makeProps({ members, ownerId: 'u1' })} />);
    expect(screen.getByText(/Owner/)).toBeInTheDocument();
  });

  it('does not show owner badge for regular members', () => {
    const members = [
      { userId: 'u2', name: 'Bob', username: 'bob', role: 'member' as const },
    ];
    render(<MembersTab {...makeProps({ members, ownerId: 'u1' })} />);
    expect(screen.queryByText(/Owner/)).not.toBeInTheDocument();
  });

  it('renders empty state when members list is empty', () => {
    render(<MembersTab {...makeProps({ members: [] })} />);
    expect(screen.getByText('No members yet')).toBeInTheDocument();
    expect(screen.getByText(/Share the invite link/)).toBeInTheDocument();
  });

  it('hides admin force-add section for non-admin users', () => {
    render(<MembersTab {...makeProps({ isAdmin: false })} />);
    expect(screen.queryByText('Add member')).not.toBeInTheDocument();
    expect(screen.queryByText('Admin only')).not.toBeInTheDocument();
  });

  it('shows admin force-add section for admin users', () => {
    render(<MembersTab {...makeProps({ isAdmin: true })} />);
    expect(screen.getByText('Admin only')).toBeInTheDocument();
    expect(screen.getByText('Add member')).toBeInTheDocument();
  });

  it('calls onForceAdd when admin clicks Add member', async () => {
    const user = userEvent.setup();
    const onForceAdd = vi.fn();
    render(<MembersTab {...makeProps({ isAdmin: true, onForceAdd })} />);
    await user.click(screen.getByText('Add member'));
    expect(onForceAdd).toHaveBeenCalledOnce();
  });

  it('disables Add member button when adminAddBusy is true', () => {
    render(<MembersTab {...makeProps({ isAdmin: true, adminAddBusy: true })} />);
    const btn = screen.getByRole('button', { name: /adding/i });
    expect(btn).toBeDisabled();
  });

  it('shows "Adding..." text when adminAddBusy is true', () => {
    render(<MembersTab {...makeProps({ isAdmin: true, adminAddBusy: true })} />);
    expect(screen.getByText('Adding…')).toBeInTheDocument();
  });

  it('falls back to username when name is missing', () => {
    const members = [
      { userId: 'u4', username: 'dave_99' },
    ];
    render(<MembersTab {...makeProps({ members, ownerId: undefined })} />);
    expect(screen.getByText('dave_99')).toBeInTheDocument();
  });

  // --- Manage disclosure ---

  it('shows a "Manage" button only on non-owner non-self rows when isOwner is true', () => {
    render(<MembersTab {...makeProps({ isOwner: true, currentUserId: 'u1' })} />);
    expect(screen.getAllByRole('button', { name: /^Manage / })).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Manage Bob' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: 'Manage Charlie' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Manage Alice' })).not.toBeInTheDocument();
  });

  it('does not render "Manage" for the current user row', () => {
    render(<MembersTab {...makeProps({ isOwner: true, currentUserId: 'u2' })} />);
    expect(screen.queryByRole('button', { name: 'Manage Bob' })).not.toBeInTheDocument();
  });

  it('hides all "Manage" buttons when isOwner is false', () => {
    render(<MembersTab {...makeProps({ isOwner: false, currentUserId: 'u2' })} />);
    expect(screen.queryByRole('button', { name: /^Manage / })).not.toBeInTheDocument();
  });

  it('reveals labelled Make owner and Remove from crew buttons and calls the handlers', async () => {
    const user = userEvent.setup();
    const onKick = vi.fn();
    const onTransferOwnership = vi.fn();
    render(<MembersTab {...makeProps({ isOwner: true, currentUserId: 'u1', onKick, onTransferOwnership })} />);
    const manage = screen.getByRole('button', { name: 'Manage Bob' });
    await user.click(manage);
    expect(manage).toHaveAttribute('aria-expanded', 'true');
    const group = screen.getByRole('group', { name: 'Manage Bob' });
    await user.click(within(group).getByRole('button', { name: 'Make owner' }));
    expect(onTransferOwnership).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u2' }));
    await user.click(within(group).getByRole('button', { name: 'Remove from crew' }));
    expect(onKick).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u2' }));
  });

  it('omits Remove from crew when onKick is not given', async () => {
    const user = userEvent.setup();
    render(<MembersTab {...makeProps({ isOwner: true, currentUserId: 'u1' })} />);
    await user.click(screen.getByRole('button', { name: 'Manage Bob' }));
    expect(screen.getByRole('button', { name: 'Make owner' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove from crew' })).not.toBeInTheDocument();
  });

  it('shows Leave crew to every member and Delete crew only to the owner', () => {
    const { rerender } = render(
      <MembersTab {...makeProps({ isOwner: true, currentUserId: 'u1', onLeaveCrew: vi.fn(), onDeleteCrew: vi.fn() })} />,
    );
    expect(screen.getByRole('heading', { name: 'Danger zone' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Delete crew/ })).toBeInTheDocument();
    for (const name of [/Leave crew/, /Delete crew/]) {
      expect(screen.getByRole('button', { name })).toHaveClass('border-accent-coral/60', 'hover:text-text-danger');
      expect(screen.getByRole('button', { name })).not.toHaveClass('hover:text-text-primary');
    }
    expect(screen.getByRole('button', { name: /Leave crew/ })).toBeInTheDocument();
    rerender(<MembersTab {...makeProps({ onLeaveCrew: vi.fn(), onDeleteCrew: vi.fn() })} />);
    expect(screen.queryByRole('button', { name: /Delete crew/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Leave crew/ })).toBeInTheDocument();
  });

  it('marks the current user with (you)', () => {
    render(<MembersTab {...makeProps({ currentUserId: 'u2' })} />);
    expect(screen.getByText('(you)')).toBeInTheDocument();
    expect(screen.queryByText('Alice (you)')).not.toBeInTheDocument();
  });

  it('renders a photo for a member with an avatar and initials for the rest', () => {
    const members = [
      { userId: 'u1', name: 'Alice', username: 'alice', avatarKey: 'u1', avatarVersion: '3' },
      { userId: 'u2', name: 'Bob', username: 'bob' },
    ];
    const { container } = render(<MembersTab {...makeProps({ members })} />);
    // The name sits beside the avatar, so the photo is decorative (empty alt).
    const imgs = container.querySelectorAll('img[alt=""]');
    expect(imgs).toHaveLength(1);
    expect(imgs[0]).toHaveAttribute('src', '/uploads/avatars/u1.webp?v=3');
  });

  it('shows the member count against the cap', () => {
    const members = Array.from({ length: 28 }, (_, i) => ({ id: `m${i}`, userId: `u${i}`, name: `N${i}` }));
    render(<MembersTab {...makeProps({ members, maxMembers: 30 })} />);
    expect(screen.getByText('28 of 30 members')).toBeInTheDocument();
  });

  it('shows day chips with per-day answers for members who answered', () => {
    useFestivalStore.setState({
      currentFestival: { id: 'f1' } as never,
      days: [
        { id: 'd0', festivalId: 'f1', date: '2026-11-06', label: 'Friday' },
        { id: 'd1', festivalId: 'f1', date: '2026-11-07', label: 'Saturday' },
      ] as never,
    });
    useCrewStore.setState({
      activeCrew: { id: 'c1', festivalId: 'f1' } as never,
      crewDays: [
        { userId: 'u1', dayIndex: 0, answer: 'going' },
        { userId: 'u1', dayIndex: 1, answer: 'maybe' },
      ],
    } as never);
    render(<MembersTab {...makeProps()} />);
    expect(screen.getByRole('list', { name: 'Alice' })).toHaveTextContent('Fri, goingSat?, maybe');
    expect(screen.queryByRole('list', { name: /^Charlie/ })).not.toBeInTheDocument();
  });

  it('shows no day chips while another festival is loaded', () => {
    useFestivalStore.setState({
      currentFestival: { id: 'f2' } as never,
      days: [{ id: 'd0', festivalId: 'f2', date: '2026-12-01', label: 'Tuesday' }] as never,
    });
    useCrewStore.setState({
      activeCrew: { id: 'c1', festivalId: 'f1' } as never,
      crewDays: [{ userId: 'u1', dayIndex: 0, answer: 'going' }],
    } as never);
    render(<MembersTab {...makeProps()} />);
    expect(screen.queryByRole('list', { name: /^Alice/ })).not.toBeInTheDocument();
  });
});

describe('MembersTab safety menu', () => {
  it('shows the report and block menu on other members, not on the signed-in row', () => {
    useCrewStore.setState({ activeCrew: { id: 'c1', festivalId: 'f1' } as never } as never);
    render(<MembersTab {...makeProps()} />);
    expect(screen.getByRole('button', { name: 'Report or block: Alice' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Report or block: Charlie' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Report or block: Bob/ })).not.toBeInTheDocument();
  });

  it('shows no safety menu while no crew is active', () => {
    useCrewStore.setState({ activeCrew: null } as never);
    render(<MembersTab {...makeProps()} />);
    expect(screen.queryByRole('button', { name: /^Report or block/ })).not.toBeInTheDocument();
  });

  it('keeps (you) outside the clamped name and titles the full name', () => {
    render(<MembersTab {...makeProps()} />);
    const name = screen.getByText('Bob');
    expect(name).toHaveClass('line-clamp-2');
    expect(name.parentElement).toHaveAttribute('title', 'Bob');
    expect(screen.getByText('(you)')).not.toBe(name);
  });

  it('renders the tail between the member list and Membership, and Danger zone last', () => {
    render(<MembersTab {...makeProps({ isOwner: true, currentUserId: 'u1', onLeaveCrew: vi.fn(), onDeleteCrew: vi.fn(), tail: <div data-testid="tail" /> })} />);
    const follows = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const tail = screen.getByTestId('tail');
    expect(follows(screen.getByText('Charlie'), tail)).toBe(true);
    expect(follows(tail, screen.getByRole('heading', { name: 'Membership' }))).toBe(true);
    expect(follows(screen.getByRole('heading', { name: 'Membership' }), screen.getByRole('heading', { name: 'Danger zone' }))).toBe(true);
  });

  it.each([['a full crew', makeProps().members], ['an empty list', []]])(
    'keeps the people and the setup rows in two panes for %s',
    (_name, members) => {
      const { container } = render(<MembersTab {...makeProps({ members, tail: <div data-testid="tail" /> })} />);
      const panes = container.querySelector('.page-panes')!.children;
      expect(panes).toHaveLength(2);
      expect(panes[0]).toContainElement(screen.getByText(members.length ? 'Who is in' : 'No members yet'));
      expect(panes[1]).toContainElement(screen.getByTestId('tail'));
    },
  );

  it('hides the manage actions on an archived festival', () => {
    render(<MembersTab {...makeProps({ isOwner: true, currentUserId: 'u1', readOnly: true })} />);
    expect(screen.queryByRole('button', { name: /^Manage/ })).not.toBeInTheDocument();
  });
});

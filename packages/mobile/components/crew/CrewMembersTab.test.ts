import { describe, expect, it, vi } from 'vitest';
import { crewCopy, festivalForCrew } from '@festie/shared/utils';
import { read } from '../../__tests__/read-source';
import CrewColumns from './CrewColumns';
import CrewMembersTab from './CrewMembersTab';

const h = vi.hoisted(() => ({ ended: false }));
vi.mock('react', () => ({ useRef: (v: unknown) => ({ current: v }), useState: (v: unknown) => [v, () => {}] }));
vi.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  TextInput: 'TextInput',
  FlatList: 'FlatList',
  ActivityIndicator: 'ActivityIndicator',
}));
vi.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
vi.mock('@festie/shared/stores', () => ({ useFestivalStore: {}, useModerationStore: () => ['u3'] }));
vi.mock('@festie/shared/hooks', () => ({
  useFestivalEnded: () => h.ended,
  useCrewDaysIndex: () => new Map([['u1', new Map([[0, 'going'], [1, 'maybe']])]]),
}));
vi.mock('../../hooks/useTokens', () => ({
  useTokens: () => ({ iconSize: {}, colors: { accent: {}, text: {} }, spacing: [] }),
  useLargeText: () => false,
  MAX_FONT_SCALE: 1,
}));
vi.mock('../../hooks/useKeyboardInset', () => ({ useKeyboardInset: () => 0 }));
vi.mock('./styles', () => ({ useStyles: () => ({}) }));
vi.mock('./CrewSection', () => ({ default: 'CrewSection' }));
vi.mock('./MemberSafetySheet', () => ({ default: 'MemberSafetySheet' }));
vi.mock('../Button', () => ({ default: 'Button' }));
vi.mock('../AppPressable', () => ({ default: 'AppPressable' }));
vi.mock('../TextField', () => ({ default: 'TextField' }));
vi.mock('../Avatar', () => ({ default: 'Avatar' }));
vi.mock('../EmptyState', () => ({ default: 'EmptyState' }));
vi.mock('../SectionLabel', () => ({ default: 'SectionLabel' }));
vi.mock('../CrewMyDays', () => ({ default: 'CrewMyDays' }));
vi.mock('../CrewLockRow', () => ({ default: 'CrewLockRow' }));
vi.mock('../MemberDayChips', () => ({ default: 'MemberDayChips' }));

function testIds(node: unknown): string[] {
  if (!node || typeof node !== 'object') return [];
  const own = (node as { testID?: unknown }).testID;
  return [...(typeof own === 'string' ? [own] : []), ...Object.values(node).flatMap(testIds)];
}

// The festival on screen is archived; the crew may or may not belong to it.
function render(crewFestivalId: string) {
  const crew = { id: 'c1', name: 'Crew', owner: 'u1', festivalId: crewFestivalId, inviteCode: 'ABC123' };
  return testIds(
    CrewMembersTab({
      crew,
      crewFestival: festivalForCrew(crew, { id: 'ended' }),
      readOnly: true,
      isOwner: true,
      user: { id: 'u1' },
      members: [],
    } as unknown as Parameters<typeof CrewMembersTab>[0]),
  );
}

describe('CrewMembersTab with an archived festival selected', () => {
  it('keeps the invite controls and Manage for a crew of another, live festival', () => {
    const ids = render('live');
    expect(ids).toContain('crew-action-share-invite');
    expect(ids).toContain('crew-action-show-invite-qr');
    expect(ids).toContain('crew-action-leave');
    expect(ids).toContain('crew-action-delete');
  });

  it('hides them for the crew of the archived festival', () => {
    expect(render('ended')).toEqual(['crew-action-reform']);
  });
});

function find(node: unknown, type: string): Record<string, unknown> | undefined {
  if (!node || typeof node !== 'object') return undefined;
  const element = node as { type?: unknown; props?: Record<string, unknown> };
  if (element.type === type) return element.props;
  for (const child of Object.values(node)) {
    const hit = find(child, type);
    if (hit) return hit;
  }
  return undefined;
}

/** The props of the shared Button with this testID. */
function button(node: unknown, testID: string): Record<string, unknown> | undefined {
  if (!node || typeof node !== 'object') return undefined;
  const { type, props } = node as { type?: unknown; props?: Record<string, unknown> };
  if (type === 'Button' && props?.testID === testID) return props;
  return Object.values(node).map((child) => button(child, testID)).find(Boolean);
}

describe('CrewMembersTab invite code', () => {
  const tree = (inviteExpired: boolean, isOwner: boolean) => {
    const crew = { id: 'c1', name: 'Crew', owner: 'u1', inviteCode: 'ABC123' };
    return CrewMembersTab({
      crew,
      readOnly: false,
      isOwner,
      inviteExpired,
      user: { id: isOwner ? 'u1' : 'u2' },
      members: [],
    } as unknown as Parameters<typeof CrewMembersTab>[0]);
  };

  it('lets every member share a valid invite; only the owner can make a new code', () => {
    for (const isOwner of [true, false]) {
      const ids = testIds(tree(false, isOwner));
      expect(ids).toContain('crew-action-share-invite');
      expect(ids).toContain('crew-action-show-invite-qr');
      expect(ids.includes('crew-action-regenerate-invite')).toBe(isOwner);
    }
  });

  it('replaces a valid code from the invite card with a quiet button, not from Manage', () => {
    const columns = find(tree(false, true), 'FlatList')!.ListFooterComponent as { props: { children: unknown } };
    const { left, right } = find(columns, CrewColumns as unknown as string) as { left: unknown; right: unknown };
    expect(button(left, 'crew-action-regenerate-invite')).toMatchObject({ variant: 'ghost', label: 'Replace invite code' });
    expect(testIds(right)).not.toContain('crew-action-regenerate-invite');
  });

  it('shares with the words and icons of the Find card, spoken as shown', () => {
    const card = read('components/crew/CrewInviteCard.tsx');
    for (const [id, icon, label] of [
      ['crew-action-share-invite', 'share-outline', 'Share link'],
      ['crew-action-show-invite-qr', 'qr-code-outline', 'QR code'],
    ] as const) {
      const props = button(tree(false, false), id);
      expect(props).toMatchObject({ icon, label, variant: 'secondary' });
      expect(props).not.toHaveProperty('accessibilityLabel');
      expect(card).toMatch(new RegExp(`icon="${icon}"\\s+label="${label}"`));
    }
    expect(button(tree(true, true), 'crew-action-regenerate-invite')).toMatchObject({ variant: 'secondary', label: 'Get a new code' });
  });

  it('offers no share or QR code on an expired invite, and one new-code button to the owner', () => {
    for (const isOwner of [true, false]) {
      const rendered = tree(true, isOwner);
      const ids = testIds(rendered);
      expect(ids).not.toContain('crew-action-share-invite');
      expect(ids).not.toContain('crew-action-show-invite-qr');
      expect(ids.filter((id) => id === 'crew-action-regenerate-invite')).toHaveLength(isOwner ? 1 : 0);
      expect(find(rendered, 'EmptyState')?.action).toBeUndefined();
    }
  });
});

describe('CrewMembersTab totem row', () => {
  const totemRow = (totem: object) => {
    const rows = (node: unknown): Record<string, unknown>[] => {
      if (!node || typeof node !== 'object') return [];
      const own = (node as { props?: Record<string, unknown> }).props;
      return [...(own?.testID === 'crew-action-edit-totem' ? [own] : []), ...Object.values(node).flatMap(rows)];
    };
    const crew = { id: 'c1', name: 'Crew', owner: 'u1', ...totem };
    const props = { crew, isOwner: true, user: { id: 'u1' }, members: [] };
    return rows(CrewMembersTab(props as unknown as Parameters<typeof CrewMembersTab>[0]))[0]!;
  };

  it('explains a totem inside its row, seen and spoken, until the crew has one', () => {
    const empty = totemRow({});
    expect(empty.accessibilityHint).toBe(crewCopy.totemExplainer);
    expect(JSON.stringify(empty.children)).toContain(crewCopy.totemExplainer);
    const set = totemRow({ totem_emoji: '🦩' });
    expect(set).toMatchObject({ accessibilityLabel: 'Edit crew totem', accessibilityHint: undefined });
    expect(JSON.stringify(set.children)).not.toContain(crewCopy.totemExplainer);
  });
});

describe('CrewMembersTab member row', () => {
  const rowParts = (userId: string, readOnly = false) => {
    // An archived festival is always over.
    h.ended = readOnly;
    const crew = { id: 'c1', name: 'Crew', owner: 'u1', festivalId: 'f1' };
    const member = { userId, username: 'asir' };
    const list = find(
      CrewMembersTab({
        crew,
        crewFestival: { id: 'f1' },
        festivalDays: [{ date: '2026-11-06' }, { date: '2026-11-07' }],
        readOnly,
        user: { id: 'u1' },
        members: [member],
      } as unknown as Parameters<typeof CrewMembersTab>[0]),
      'FlatList',
    )!;
    const row = (list.renderItem as (i: { item: unknown }) => { props: { children: unknown[] } })({ item: member });
    const [, info, menu] = row.props.children as [unknown, { props: Record<string, unknown> }, unknown];
    return { info: info.props, menu };
  };

  it.each([
    ['your own row', 'u1', false, 'asir (you), Owner, going Friday; maybe Saturday'],
    ['your own row once the festival has ended', 'u1', true, 'asir (you), Owner, went Friday; maybe Saturday'],
    ['a member with no answers', 'u2', false, 'asir'],
    ['a blocked member', 'u3', false, 'asir, Blocked'],
  ])('reads %s as one stop', (_name, userId, readOnly, label) => {
    const { info } = rowParts(userId, readOnly);
    expect(info).toMatchObject({ accessible: true, accessibilityLabel: label });
    expect(JSON.stringify(info.children)).not.toContain('accessib');
  });

  it('keeps the menu button outside that stop, and off your own row', () => {
    expect(find(rowParts('u2').menu, 'AppPressable')).toMatchObject({ testID: 'crew-member-safety-u2' });
    expect(rowParts('u1').menu).toBeNull();
  });
});

describe('CrewMembersTab member menu', () => {
  // The first useState is the open member; hand one in to mount the sheet.
  const sheet = async (member: { userId: string; role?: string }, over: Record<string, unknown> = {}, setMember = vi.fn()) => {
    const react = await import('react');
    const spy = vi.spyOn(react, 'useState').mockReturnValueOnce([member, setMember] as never);
    const crew = { id: 'c1', name: 'Crew', owner: 'u1', festivalId: 'f1' };
    const rendered = CrewMembersTab({
      crew,
      crewFestival: { id: 'f1' },
      readOnly: false,
      isOwner: true,
      user: { id: 'u1' },
      members: [],
      ...over,
    } as unknown as Parameters<typeof CrewMembersTab>[0]);
    spy.mockRestore();
    return find(rendered, 'MemberSafetySheet')!;
  };

  it.each([
    ['onMakeOwner', 'handleTransfer', 'handleKick'],
    ['onRemove', 'handleKick', 'handleTransfer'],
  ])('runs %s for the open member and closes the sheet only when told', async (action, handler, other) => {
    const member = { userId: 'u2' };
    const handlers = { handleTransfer: vi.fn(), handleKick: vi.fn() };
    const setMember = vi.fn();
    const props = await sheet(member, handlers, setMember);
    (props[action] as () => void)();
    expect(handlers[handler as keyof typeof handlers]).toHaveBeenCalledWith('c1', member, expect.any(Function));
    expect(handlers[other as keyof typeof handlers]).not.toHaveBeenCalled();
    expect(setMember).not.toHaveBeenCalled();
    handlers[handler as keyof typeof handlers].mock.calls[0]![2]();
    expect(setMember).toHaveBeenCalledWith(null);
  });

  it.each([
    ['a member', { userId: 'u2' }, { isOwner: false }],
    ['an ended festival', { userId: 'u2' }, { readOnly: true }],
    ['yourself', { userId: 'u1' }, {}],
    ['the owner row', { userId: 'u3', role: 'owner' }, {}],
  ])('has no owner actions for %s', async (_name, member, over) => {
    const props = await sheet(member, over);
    expect(props.onMakeOwner).toBeUndefined();
    expect(props.onRemove).toBeUndefined();
  });

  it('keeps the closed sheet with its last member, so it can slide out', async () => {
    const react = await import('react');
    const spy = vi
      .spyOn(react, 'useState')
      .mockReturnValueOnce([null, vi.fn()] as never)
      .mockReturnValueOnce([{ member: { userId: 'u2', username: 'sam' }, opens: 1 }, vi.fn()] as never);
    const crew = { id: 'c1', name: 'Crew', owner: 'u1' };
    const rendered = CrewMembersTab({ crew, user: { id: 'u1' }, members: [] } as unknown as Parameters<typeof CrewMembersTab>[0]);
    spy.mockRestore();
    expect(find(rendered, 'MemberSafetySheet')).toMatchObject({ visible: false, member: { userId: 'u2', name: 'sam' } });
  });

  it('opens a new sheet each time, so a report for one member never shows for another', () => {
    const src = read('components/crew/CrewMembersTab.tsx');
    expect(src).toContain('setLastSafety(({ opens }) => ({ member, opens: opens + 1 }));');
    expect(src).toMatch(/<MemberSafetySheet\s+key=\{lastSafety\.opens\}\s+visible=\{safetyMember !== null\}/);
  });
});

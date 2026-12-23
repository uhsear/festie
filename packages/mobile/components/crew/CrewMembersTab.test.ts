import { describe, expect, it, vi } from 'vitest';
import { festivalForCrew } from '@festie/shared/utils';
import CrewMembersTab from './CrewMembersTab';

vi.mock('react', () => ({ useRef: (v: unknown) => ({ current: v }), useState: (v: unknown) => [v, () => {}] }));
vi.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  TextInput: 'TextInput',
  FlatList: 'FlatList',
  ActivityIndicator: 'ActivityIndicator',
}));
vi.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
vi.mock('@festie/shared/stores', () => ({ useFestivalStore: {}, useModerationStore: () => [] }));
vi.mock('../../hooks/useTokens', () => ({
  useTokens: () => ({ iconSize: {}, colors: { accent: {}, text: {} }, spacing: [] }),
  useLargeText: () => false,
  MAX_FONT_SCALE: 1,
}));
vi.mock('../../hooks/useKeyboardInset', () => ({ useKeyboardInset: () => 0 }));
vi.mock('./styles', () => ({ useStyles: () => ({}) }));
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

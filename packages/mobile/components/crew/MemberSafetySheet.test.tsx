import { beforeEach, describe, expect, it, vi } from 'vitest';
import { read } from '../../__tests__/read-source';
import MemberSafetySheet, { confirmBlock, submitReport, submitUnblock } from './MemberSafetySheet';

const mocks = vi.hoisted(() => ({
  alert: vi.fn(),
  showToast: vi.fn(),
  reportUser: vi.fn(),
  blockUser: vi.fn(),
  unblockUser: vi.fn(),
}));

vi.mock('react', () => ({ useEffect: () => {}, useState: (v: unknown) => [v, () => {}] }));
vi.mock('react-native', () => ({
  Alert: { alert: mocks.alert },
  Linking: {},
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  Text: 'Text',
  TextInput: 'TextInput',
  View: 'View',
}));
vi.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
vi.mock('../../hooks/useTokens', () => ({
  makeStyles: () => () => ({}),
  typeStyle: () => ({}),
  useTokens: () => ({}),
  MAX_FONT_SCALE: 1,
}));
vi.mock('../AppPressable', () => ({ default: 'AppPressable' }));
vi.mock('../Button', () => ({ default: 'Button' }));
vi.mock('../TextField', () => ({ default: 'TextField' }));
vi.mock('../SheetShell', () => ({ default: 'SheetShell' }));
vi.mock('@festie/shared/services/moderation', () => ({
  reportUser: mocks.reportUser,
  blockUser: mocks.blockUser,
  unblockUser: mocks.unblockUser,
}));
vi.mock('@festie/shared/stores', () => ({
  useModerationStore: () => false,
  useUIStore: { getState: () => ({ showToast: mocks.showToast }) },
}));

const input = { userId: 'u2', crewId: 'c1', reason: 'spam' as const, details: 'x' };
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => vi.clearAllMocks());

describe('submitReport', () => {
  it('posts the report and shows a success toast', async () => {
    mocks.reportUser.mockResolvedValue({ id: 'r1' });
    expect(await submitReport(input)).toBe(true);
    expect(mocks.reportUser).toHaveBeenCalledWith({ reportedUserId: 'u2', crewId: 'c1', reason: 'spam', details: 'x' });
    expect(mocks.showToast).toHaveBeenCalledWith('Report sent', { kind: 'success' });
  });

  it('shows an error toast and returns false when the send fails', async () => {
    mocks.reportUser.mockRejectedValue(new Error('offline'));
    expect(await submitReport(input)).toBe(false);
    expect(mocks.showToast.mock.calls[0]![1]).toEqual({ kind: 'error' });
  });
});

describe('confirmBlock', () => {
  const press = () => mocks.alert.mock.calls[0]![2].find((b: { style?: string }) => b.style === 'destructive').onPress();

  it('blocks nobody until the destructive button is pressed', () => {
    confirmBlock('Sam', 'u2', 'c1', vi.fn());
    expect(mocks.alert).toHaveBeenCalledTimes(1);
    expect(mocks.blockUser).not.toHaveBeenCalled();
  });

  it('blocks, toasts and closes after the confirmation', async () => {
    mocks.blockUser.mockResolvedValue(undefined);
    const onDone = vi.fn();
    confirmBlock('Sam', 'u2', 'c1', onDone);
    press();
    await flush();
    expect(mocks.blockUser).toHaveBeenCalledWith('u2', 'c1');
    expect(mocks.showToast).toHaveBeenCalledWith('Member blocked', { kind: 'success' });
    expect(onDone).toHaveBeenCalled();
  });

  it('keeps the sheet open and toasts an error when the block fails', async () => {
    mocks.blockUser.mockRejectedValue(new Error('offline'));
    const onDone = vi.fn();
    confirmBlock('Sam', 'u2', 'c1', onDone);
    press();
    await flush();
    expect(onDone).not.toHaveBeenCalled();
    expect(mocks.showToast.mock.calls[0]![1]).toEqual({ kind: 'error' });
  });
});

describe('submitUnblock', () => {
  it('unblocks and toasts', async () => {
    mocks.unblockUser.mockResolvedValue(undefined);
    expect(await submitUnblock('u2', 'c1')).toBe(true);
    expect(mocks.showToast).toHaveBeenCalledWith('Member unblocked', { kind: 'success' });
  });
});

describe('CrewMembersTab row control', () => {
  it('shows the safety control on non-self rows and mounts the sheet', () => {
    const src = read('components/crew/CrewMembersTab.tsx');
    expect(src).toContain('{!isSelf ? (');
    expect(src).toContain('crew-member-safety-');
    expect(src).toContain('<MemberSafetySheet');
  });
});

describe('MemberSafetySheet menu', () => {
  const menu = (props: { onMakeOwner?: () => void; onRemove?: () => void }) =>
    JSON.stringify(
      MemberSafetySheet({ visible: true, crewId: 'c1', member: { userId: 'u2', name: 'Sam' }, onClose: () => {}, ...props }),
    );

  it('adds the owner actions, apart from Report and Block, under Member options', () => {
    const owner = menu({ onMakeOwner: () => {}, onRemove: () => {} });
    const order = ['Member options', 'Make owner Sam', 'Remove from crew Sam', 'Report Sam', 'Block Sam'];
    const at = order.map((text) => owner.indexOf(text));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it('keeps Report or block for everyone else', () => {
    const plain = menu({});
    expect(plain).toContain('Report or block');
    expect(plain).toContain('Report Sam');
    expect(plain).toContain('Block Sam');
    expect(plain).not.toContain('Member options');
    expect(plain).not.toContain('Make owner');
    expect(plain).not.toContain('Remove from crew');
  });
});

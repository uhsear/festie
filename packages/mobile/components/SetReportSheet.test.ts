import { beforeEach, describe, expect, it, vi } from 'vitest';
import { read } from '../__tests__/read-source';
import { submitSetReport } from './SetReportSheet';

const mocks = vi.hoisted(() => ({ showToast: vi.fn(), reportSet: vi.fn() }));

vi.mock('react', () => ({ useState: (v: unknown) => [v, () => {}] }));
vi.mock('react-native', () => ({
  Alert: { alert: vi.fn() },
  Linking: {},
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  Text: 'Text',
  TextInput: 'TextInput',
}));
vi.mock('../hooks/useTokens', () => ({
  makeStyles: () => () => ({}),
  typeStyle: () => ({}),
  useTokens: () => ({}),
  MAX_FONT_SCALE: 1,
}));
vi.mock('./Button', () => ({ default: 'Button' }));
vi.mock('./SheetShell', () => ({ default: 'SheetShell' }));
vi.mock('@festie/shared/services/moderation', () => ({ reportSet: mocks.reportSet }));
vi.mock('@festie/shared/stores', () => ({ useUIStore: { getState: () => ({ showToast: mocks.showToast }) } }));

const input = { festivalId: 'f1', setId: 's1', reason: 'wrong_time' as const, details: 'x' };

beforeEach(() => vi.clearAllMocks());

describe('submitSetReport', () => {
  it('posts the set report and shows a success toast', async () => {
    mocks.reportSet.mockResolvedValue({ id: 'r1' });
    expect(await submitSetReport(input)).toBe(true);
    expect(mocks.reportSet).toHaveBeenCalledWith(input);
    expect(mocks.showToast).toHaveBeenCalledWith('Report sent', { kind: 'success' });
  });

  it('shows an error toast and returns false when the send fails', async () => {
    mocks.reportSet.mockRejectedValue(new Error('offline'));
    expect(await submitSetReport(input)).toBe(false);
    expect(mocks.showToast.mock.calls[0]![1]).toEqual({ kind: 'error' });
  });
});

describe('set detail wiring', () => {
  it('shows the report row to a signed-in member only and mounts the sheet with the set and festival ids', () => {
    const src = read('app/set/[setId].tsx');
    expect(src).toMatch(/user && currentFestival \? \(\s*<Button[\s\S]*?MODERATION_COPY\.reportSetAction/);
    expect(src).toMatch(/<SetReportSheet[\s\S]*?festivalId=\{currentFestival\.id\}[\s\S]*?setId=\{set\.id\}/);
  });
});

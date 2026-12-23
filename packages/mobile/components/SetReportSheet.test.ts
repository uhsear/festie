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
vi.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
vi.mock('./AppPressable', () => ({ default: 'AppPressable' }));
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

describe('r6 small a11y fixes (source guards)', () => {
  it('report sheet uses AppPressable and a radio icon for the selected reason', () => {
    const src = read('components/SetReportSheet.tsx');
    expect(src).not.toMatch(/<Pressable/);
    expect(src).toMatch(/radio-button-on/);
    expect(src).toMatch(/minHeight: 48/);
  });
  it('crew switcher titles by mode, autofocuses the code field and labels Past and member count', () => {
    const src = read('components/CrewSwitcherSheet.tsx');
    expect(src).toMatch(/'Create a crew'/);
    expect(src).toMatch(/'Join a crew'/);
    expect(src).toMatch(/autoFocus/);
    expect(src).toMatch(/, Past/);
  });
  it('no-crew join field is not named like the button', () => {
    expect(read('components/crew/CrewNoCrewView.tsx')).toMatch(/accessibilityLabel="Invite code or link"/);
  });
  it('join screen guards double taps with a local joining flag', () => {
    const src = read('app/join/[code].tsx');
    expect(src).not.toMatch(/crewLoading/);
    expect(src).toMatch(/joinInFlight\.current\) return/);
    expect(src).toMatch(/loading=\{joining\}/);
  });
  it('auth field no longer repeats the label as placeholder', () => {
    expect(read('components/AuthField.tsx')).not.toMatch(/placeholder=\{label\}/);
    expect(read('components/TextField.tsx')).not.toMatch(/placeholder=\{label\}/);
  });
  it('privacy scrolls back to the contents card and renders summary bullets plain', () => {
    const src = read('app/privacy.tsx');
    expect(src).toMatch(/scrollTo\(\{ y: tocTop\.current \}\)/);
    expect(src).toMatch(/<Bullet key=\{i\} text=\{line\} plain \/>/);
    expect(src).toMatch(/isLongSection\(section\) \?/);
  });
});

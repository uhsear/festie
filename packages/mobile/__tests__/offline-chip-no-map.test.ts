import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildOfflineSteps, summarizeOffline } from '@festie/shared/utils';
import { read } from './read-source';

const h = vi.hoisted(() => ({
  offlineMode: false,
  hook: {} as Record<string, unknown>,
  download: vi.fn(),
  reminder: vi.fn(),
  push: vi.fn(),
}));

// No React renderer in this node harness: every hook the chip uses is mocked, so it is called as a plain function.
vi.mock('react-native', () => ({ View: 'View', Text: 'Text' }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
vi.mock('@festie/shared/stores', () => ({
  useAuthStore: (sel: (s: unknown) => unknown) => sel({ user: { id: 'u1' } }),
  useFestivalDataStore: (sel: (s: unknown) => unknown) => sel({ currentFestival: { id: 'f1' } }),
  useUIStore: (sel: (s: unknown) => unknown) => sel({ offlineMode: h.offlineMode }),
}));
vi.mock('../hooks/useTokens', () => ({
  makeStyles: () => () => ({}),
  typeStyle: () => ({}),
  useTokens: () => ({ iconSize: {}, colors: { accent: { aqua: 'aqua', coral: 'coral' }, text: { muted: 'muted' } } }),
  MAX_FONT_SCALE: 1,
}));
vi.mock('../hooks/useOfflineDownload', () => ({ useOfflineDownload: () => h.hook }));
vi.mock('../hooks/useOfflinePackReminder', () => ({ useOfflinePackReminder: h.reminder }));
vi.mock('expo-router', () => ({ useRouter: () => ({ push: h.push }) }));
vi.mock('../components/AppPressable', () => ({ default: 'AppPressable' }));

const { default: OfflineStatusChip } = await import('../components/OfflineStatusChip');
const { default: FestivalReadyCard } = await import('../components/FestivalReadyCard');

type Status = 'idle' | 'syncing' | 'ready' | 'error';
type Props = Record<string, unknown> & { children: ReactElement<Props> };

/** Sets what useOfflineDownload reports. */
function mockDownload(schedule: Status, rest: Status, opts: { hasMap?: boolean; isDownloading?: boolean } = {}) {
  const at = (status: Status) => ({ status, syncedAt: status === 'ready' ? Date.now() : null });
  const steps = buildOfflineSteps(
    { schedule: at(schedule), picks: at(rest), crew: at(rest), weather: at(rest), art: at(rest) },
    { hasCrew: true, map: null },
  );
  h.hook = { summary: summarizeOffline(steps, 'live'), download: h.download, isDownloading: false, hasMap: true, ...opts };
}

/** The chip's pill (a pressable, or a plain View once saved) for the given step states. */
function chip(...args: Parameters<typeof mockDownload>) {
  mockDownload(...args);
  const outer = OfflineStatusChip({}) as ReactElement<Props>;
  const row = (outer.type as (p: Props) => ReactElement<Props>)(outer.props);
  const pill = row.props.children;
  const [, icon, text] = (pill.props.children.props as unknown as { children: ReactElement<Props>[] }).children;
  return { type: pill.type, props: pill.props, icon: icon!.props, text: String(text!.props.children).trim() };
}

beforeEach(() => {
  h.offlineMode = false;
});

describe('OfflineStatusChip on an unmapped festival', () => {
  it('words the offer as saving the schedule, not downloading, when there is no map', () => {
    expect(chip('idle', 'idle', { hasMap: false }).text).toBe('Save schedule offline');
    expect(chip('ready', 'idle', { hasMap: false }).text).toBe('Save schedule offline · 1 of 5 saved');
    expect(chip('idle', 'idle').text).toBe('Download for offline');
  });
});

describe('OfflineStatusChip while offline', () => {
  beforeEach(() => {
    h.offlineMode = true;
  });

  it('keeps showing a saved festival as available', () => {
    const { type, icon, text } = chip('ready', 'ready');
    expect(type).toBe('View');
    expect(icon.name).toBe('checkmark-circle');
    expect(text).toBe('Available offline · saved just now');
  });

  it('disables an unsaved download and asks for a connection', () => {
    const { props, text } = chip('ready', 'idle');
    expect(text).toBe('Connect to download');
    expect(props).toMatchObject({
      disabled: true,
      accessibilityLabel: 'Connect to download',
      accessibilityState: { busy: false, disabled: true },
    });
  });

  it('keeps a running download busy', () => {
    const { props, text } = chip('ready', 'syncing', { isDownloading: true });
    expect(text).toBe('Downloading for offline…');
    expect(props).toMatchObject({ disabled: true, accessibilityState: { busy: true, disabled: true } });
  });
});

describe('OfflineStatusChip behind the Festival ready card', () => {
  it('draws nothing when hidden and still schedules the day-before reminder', () => {
    mockDownload('idle', 'idle');
    h.reminder.mockClear();
    const outer = OfflineStatusChip({ remind: true, hidden: true }) as ReactElement<Props>;
    expect((outer.type as (p: Props) => unknown)(outer.props)).toBeNull();
    expect(h.reminder).toHaveBeenCalledWith('f1', false, true, true);
  });

  it.each<[string, Status, Status, boolean]>([
    ['offers nothing while no download has started', 'idle', 'idle', false],
    ['offers nothing while the rest is not saved', 'ready', 'idle', false],
    ['shows a running download', 'ready', 'syncing', true],
    ['shows a failed download', 'ready', 'error', true],
  ])('behind the closed card it %s', (_name, schedule, rest, shown) => {
    mockDownload(schedule, rest);
    const outer = OfflineStatusChip({ hidden: 'idle' }) as ReactElement<Props>;
    expect((outer.type as (p: Props) => unknown)(outer.props) !== null).toBe(shown);
  });
});

describe('the Festival ready card', () => {
  const ready = { visible: true, items: [], progressLabel: '1 of 4 done', hide: vi.fn() };
  const parts = (open: boolean, onToggle = vi.fn()) =>
    (FestivalReadyCard({ ready: ready as never, open, onToggle }) as ReactElement<{ children: (ReactElement<Props> | null)[] }>).props.children;

  it('is one button that says the progress once and opens the steps', () => {
    const onToggle = vi.fn();
    const [row, ...rest] = parts(false, onToggle);
    expect(row!.props).toMatchObject({
      accessibilityRole: 'button',
      accessibilityState: { expanded: false },
      accessibilityLabel: 'Festival ready, 1 of 4 done',
    });
    expect(rest).toEqual([null, null]);
    (row!.props.onPress as () => void)();
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('shows the steps and Hide when open', () => {
    const [row, steps, hide] = parts(true);
    expect(row!.props.accessibilityState).toEqual({ expanded: true });
    expect(steps!.type).toBe('View');
    expect(hide!.props.onPress).toBe(ready.hide);
  });
});

describe('the download row of the Festival ready card', () => {
  const item = { key: 'offline', label: 'Download for offline', hint: 'Keep it.', done: false, a11y: 'Download for offline, not done yet' };
  function row(...args: Parameters<typeof mockDownload>) {
    mockDownload(...args);
    const ready = { visible: true, items: [item], doneCount: 0, total: 4, progressLabel: '', hide: vi.fn() };
    const card = FestivalReadyCard({ ready: ready as never, open: true, onToggle: vi.fn() }) as ReactElement<{ children: ReactElement<Props>[] }>;
    const outer = (card.props.children[1]!.props.children as unknown as ReactElement<Props>[])[0]!;
    const { props } = (outer.type as (p: Props) => ReactElement<Props>)(outer.props);
    const { caption, chevron, actionIcon } = props.children.props;
    return { props, caption, chevron, actionIcon };
  }

  it('starts the download in place, with no jump to Picks', () => {
    const { props, caption, chevron, actionIcon } = row('idle', 'idle');
    expect(caption).toBe('Keep it.');
    expect(chevron).toBeUndefined();
    expect(actionIcon).toBe('download-outline');
    expect(props).toMatchObject({ disabled: false, accessibilityLabel: item.a11y });
    h.download.mockClear();
    (props.onPress as () => void)();
    expect(h.download).toHaveBeenCalledTimes(1);
    expect(h.push).not.toHaveBeenCalled();
  });

  it('says when the download runs, failed or needs signal, and works as the chip does', () => {
    const running = row('ready', 'syncing');
    expect(running.caption).toBe('Downloading for offline…');
    expect(running.props).toMatchObject({ disabled: true, accessibilityState: { busy: true, disabled: true } });
    const failed = row('ready', 'error');
    expect(failed.caption).toBe('Offline download incomplete · Try again');
    expect(failed.props.disabled).toBe(false);
    h.offlineMode = true;
    const blocked = row('idle', 'idle');
    expect(blocked.props).toMatchObject({ disabled: true, accessibilityLabel: `${item.a11y}, Connect to download` });
  });

  it('is a plain row once done, so only the chip can say that another step failed', () => {
    const ready = { visible: true, items: [{ ...item, done: true }], doneCount: 1, total: 4, progressLabel: '', hide: vi.fn() };
    const card = FestivalReadyCard({ ready: ready as never, open: true, onToggle: vi.fn() }) as ReactElement<{ children: ReactElement<Props>[] }>;
    const done = (card.props.children[1]!.props.children as unknown as ReactElement<Props>[])[0]!;
    expect(done.type).toBe('View');
    expect(done.props.onPress).toBeUndefined();
    expect(chip('ready', 'error').text).toBe('Offline download incomplete · Try again');
  });
});

describe('the saved map after the festival', () => {
  it('keeps the delete control on Picks only for a signed-out person, who cannot open More', () => {
    const src = read('components/OfflineReadinessCard.tsx');
    expect(src).toContain('if (summary.hidden) return signedOut ? deleteMapButton : null;');
    expect(src).toContain('hasMap && mapReady ? (');
    expect(src).toMatch(/label="Delete downloaded map"[^/]*icon="trash-outline"[^/]*onPress=\{removeMap\}/);
  });

  it('gives a signed-in person the delete row in More, only while a map is saved', () => {
    const src = read('components/AccountDataSection.tsx');
    expect(src).toContain('useOfflineDownload(festivalId)');
    expect(src).toContain('if (!hasMap || !mapReady) return null;');
    // One stray tap must not delete a map that cannot be downloaded again without a signal.
    expect(src).toContain('onPress={confirmDelete}');
    expect(src).toMatch(/style: 'destructive', onPress: removeMap/);
    expect(src).not.toContain('onPress={removeMap}');
    expect(src).toContain('Delete downloaded map');
  });
});

describe('an archived festival', () => {
  it('is passed to the summary by the download hook', () => {
    expect(read('hooks/useOfflineDownload.ts')).toContain(
      'summarizeOffline(steps, festivalPhase(currentFestival, days), isFestivalArchived(currentFestival))',
    );
  });
});

describe('OfflineStatusChip online', () => {
  it('starts the download and names the steps not saved yet', () => {
    const { props } = chip('ready', 'idle');
    expect(props.disabled).toBe(false);
    expect(props.onPress).toBe(h.download);
    expect(props.accessibilityLabel).toBe(
      'Download for offline · 1 of 5 saved. Not saved yet: My picks, Crew plan, Weather, Artist art',
    );
  });

  it('marks a failed step in coral and offers a retry', () => {
    const { icon, text } = chip('ready', 'error');
    expect(icon).toMatchObject({ name: 'alert-circle', color: 'coral' });
    expect(text).toBe('Offline download incomplete · Try again');
  });
});

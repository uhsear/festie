import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildOfflineSteps, summarizeOffline } from '@festie/shared/utils';
import { read } from './read-source';

const h = vi.hoisted(() => ({ offlineMode: false, hook: {} as Record<string, unknown>, download: vi.fn() }));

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
vi.mock('../hooks/useOfflinePackReminder', () => ({ useOfflinePackReminder: () => {} }));
vi.mock('../components/AppPressable', () => ({ default: 'AppPressable' }));

const { default: OfflineStatusChip } = await import('../components/OfflineStatusChip');

type Status = 'idle' | 'syncing' | 'ready' | 'error';
type Props = Record<string, unknown> & { children: ReactElement<Props> };

/** The chip's pill (a pressable, or a plain View once saved) for the given step states. */
function chip(schedule: Status, rest: Status, opts: { hasMap?: boolean; isDownloading?: boolean } = {}) {
  const at = (status: Status) => ({ status, syncedAt: status === 'ready' ? Date.now() : null });
  const steps = buildOfflineSteps(
    { schedule: at(schedule), picks: at(rest), crew: at(rest), weather: at(rest), art: at(rest) },
    { hasCrew: true, map: null },
  );
  h.hook = { summary: summarizeOffline(steps, 'live'), download: h.download, isDownloading: false, hasMap: true, ...opts };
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

describe('the saved map after the festival', () => {
  it('keeps its delete control when the card hides the offer', () => {
    const src = read('components/OfflineReadinessCard.tsx');
    expect(src).toContain('if (summary.hidden) return deleteMapButton;');
    expect(src).toContain('hasMap && mapReady ? (');
    expect(src).toContain('label="Delete downloaded map" variant="ghost" size="sm" icon="trash-outline" onPress={removeMap}');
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

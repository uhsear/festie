import { describe, it, expect } from 'vitest';
import { buildOfflineSteps, summarizeOffline, offlineChipState, offlineStatusLabel, offlineCardTitle, offlineActionLabel } from './offlineSummary';
import type { FestivalReadiness, SectionReadiness } from '../stores/offlineReadinessStore';

const r = (status: SectionReadiness['status'], syncedAt: number | null = status === 'ready' ? 1000 : null): SectionReadiness => ({ status, syncedAt });
const all = (status: SectionReadiness['status']): FestivalReadiness => ({
  schedule: r(status), picks: r(status), crew: r(status), weather: r(status), art: r(status),
});

describe('buildOfflineSteps', () => {
  it('leaves out crew without a crew and map when null', () => {
    const keys = buildOfflineSteps(undefined, { hasCrew: false, map: null }).map((s) => s.key);
    expect(keys).toEqual(['schedule', 'picks', 'weather', 'art']);
  });
  it('adds crew and map in order with map detail', () => {
    const steps = buildOfflineSteps(all('idle'), { hasCrew: true, map: r('idle'), mapDetail: 'x' });
    expect(steps.map((s) => s.key)).toEqual(['schedule', 'picks', 'crew', 'weather', 'art', 'map']);
    expect(steps[5]!.detail).toBe('x');
  });
});

describe('summarizeOffline', () => {
  const steps = (rd: FestivalReadiness | undefined, map: SectionReadiness | null = null) =>
    buildOfflineSteps(rd, { hasCrew: true, map });
  it('all ready is ready with Update', () => {
    const s = summarizeOffline(steps(all('ready')), 'live');
    expect(s.overall).toBe('ready');
    expect(offlineActionLabel(s)).toBe('Update');
    expect(offlineStatusLabel(s, 1000)).toContain('Available offline · saved');
  });
  it('offline, the action asks for a connection unless a download is already running', () => {
    expect(offlineActionLabel(summarizeOffline(steps(all('ready')), 'live'), true)).toBe('Connect to download');
    expect(offlineActionLabel(summarizeOffline(steps(all('syncing')), 'live'), true)).toBe('Downloading…');
  });
  it('map ready alone counts as downloaded', () => {
    const s = summarizeOffline(steps(undefined, r('ready')), 'live');
    expect(s.hasDownloaded).toBe(true);
    expect(s.overall).toBe('partial');
  });
  it('error plus ready is partial with Retry', () => {
    const s = summarizeOffline(steps({ ...all('idle'), schedule: r('ready'), art: r('error') }), 'live');
    expect(s.overall).toBe('partial');
    expect(offlineActionLabel(s)).toBe('Try again');
  });
  it('partial without an error is neutral: counts saved steps and names the pending ones', () => {
    const s = summarizeOffline(steps({ ...all('idle'), schedule: r('ready'), picks: r('ready') }), 'live');
    expect(s.overall).toBe('partial');
    expect(s.hasError).toBe(false);
    expect(s.pending).toEqual(['Crew plan', 'Weather', 'Artist art']);
    expect(offlineStatusLabel(s)).toBe('Download for offline · 2 of 5 saved');
    expect(offlineActionLabel(s)).toBe('Download');
  });
  it('names the save as the schedule, not a download, when the festival has no map', () => {
    const none = summarizeOffline(steps(all('idle')), 'live');
    expect(offlineStatusLabel(none, undefined, false)).toBe('Save schedule offline');
    expect(offlineStatusLabel(none, undefined, true)).toBe('Download for offline');
    const some = summarizeOffline(steps({ ...all('idle'), schedule: r('ready'), picks: r('ready') }), 'live');
    expect(offlineStatusLabel(some, undefined, false)).toBe('Save schedule offline · 2 of 5 saved');
  });
  it('partial with an error keeps the incomplete wording and Retry', () => {
    const s = summarizeOffline(steps({ ...all('idle'), schedule: r('ready'), art: r('error') }), 'live');
    expect(s.hasError).toBe(true);
    expect(offlineStatusLabel(s)).toBe('Offline download incomplete');
  });
  it('any syncing is syncing', () => {
    expect(summarizeOffline(steps({ ...all('ready'), weather: r('syncing') }), 'live').overall).toBe('syncing');
  });
  it('nothing saved is none', () => {
    const s = summarizeOffline(steps(undefined), 'pre');
    expect(s.overall).toBe('none');
    expect(offlineActionLabel(s)).toBe('Download');
    expect(s.lastSyncedAt).toBeNull();
  });
  const saved: [string, FestivalReadiness | undefined, SectionReadiness | null][] = [
    ['nothing', undefined, null],
    ['one step', { ...all('idle'), picks: r('ready') }, null],
    ['only the map', undefined, r('ready')],
    ['everything', all('ready'), r('ready')],
  ];
  it.each(saved)('a festival that is over offers nothing, with %s saved', (_name, rd, map) => {
    expect(summarizeOffline(steps(rd, map), 'post').hidden).toBe(true);
  });
  it.each(saved)('an archived festival offers nothing before its last day, with %s saved', (_name, rd, map) => {
    expect(summarizeOffline(steps(rd, map), 'live', true).hidden).toBe(true);
    expect(summarizeOffline(steps(rd, map), 'pre', true).hidden).toBe(true);
  });
  it.each(saved)('a live or coming festival keeps the offer, with %s saved', (_name, rd, map) => {
    expect(summarizeOffline(steps(rd, map), 'live').hidden).toBe(false);
    expect(summarizeOffline(steps(rd, map), 'pre').hidden).toBe(false);
  });
  it('a running download stays visible after the festival, archived or not', () => {
    const running = steps({ ...all('ready'), art: r('syncing') });
    expect(summarizeOffline(running, 'post').hidden).toBe(false);
    expect(summarizeOffline(running, 'post', true).hidden).toBe(false);
  });
});

describe('offlineCardTitle', () => {
  const title = (rd: FestivalReadiness | undefined) =>
    offlineCardTitle(summarizeOffline(buildOfflineSteps(rd, { hasCrew: true, map: null }), 'live'));
  it('says what is saved instead of offering a download the button already offers', () => {
    expect(title(undefined)).toBe('Not saved for offline');
    expect(title({ ...all('idle'), schedule: r('ready') })).toBe('Offline · 1 of 5 saved');
  });
  it('keeps the status wording while downloading, after a failure and once saved', () => {
    expect(title({ ...all('idle'), art: r('syncing') })).toBe('Downloading for offline…');
    expect(title({ ...all('idle'), schedule: r('ready'), art: r('error') })).toBe('Offline download incomplete');
    expect(title(all('ready'))).toMatch(/^Available offline · saved /);
  });
});

describe('offlineChipState', () => {
  const chip = (rd: FestivalReadiness, opts: Partial<Parameters<typeof offlineChipState>[1]> = {}) =>
    offlineChipState(summarizeOffline(buildOfflineSteps(rd, { hasCrew: true, map: null }), 'live'), {
      offline: false, isDownloading: false, hasMap: true, ...opts,
    });
  const some = { ...all('idle'), schedule: r('ready') };
  const failed = { ...some, art: r('error') };

  it('a saved pack stays available while offline', () => {
    const state = chip(all('ready'), { offline: true });
    expect(state).toMatchObject({ busy: false, blocked: false });
    expect(state.label).toMatch(/^Available offline · saved /);
  });
  it('an unsaved or failed pack is blocked while offline', () => {
    const blocked = { label: 'Connect to download', busy: false, blocked: true };
    expect(chip(some, { offline: true })).toEqual(blocked);
    expect(chip(failed, { offline: true })).toEqual(blocked);
  });
  it('a failed step offers a retry online', () => {
    expect(chip(failed)).toEqual({ label: 'Offline download incomplete · Try again', busy: false, blocked: false });
  });
  it('a running download stays busy when the signal drops', () => {
    const busy = { label: 'Downloading for offline…', busy: true, blocked: false };
    expect(chip({ ...some, art: r('syncing') }, { offline: true })).toEqual(busy);
    expect(chip(some, { offline: true, isDownloading: true })).toEqual(busy);
  });
  it('words the offer by whether the festival has a map', () => {
    expect(chip(some)).toEqual({ label: 'Download for offline · 1 of 5 saved', busy: false, blocked: false });
    expect(chip(all('idle'), { hasMap: false }).label).toBe('Save schedule offline');
  });
});

import { describe, expect, it } from 'vitest';
import {
  isCheapNetwork,
  ramAllowsWarm,
  shouldWarmMap,
  type WarmGateInputs,
} from './mapWarm';

const GIB = 1024 ** 3;
const wifi = { isConnected: true, type: 'wifi', isConnectionExpensive: false };
const eligible: WarmGateInputs = {
  signedIn: true,
  hasActiveCrew: true,
  ramOk: true,
  osLowPower: false,
  festivalLowPower: false,
  offline: false,
  archiveCached: false,
  network: wifi,
};

describe('ramAllowsWarm', () => {
  it('needs 5 GiB on Android and 3.5 GiB on iOS', () => {
    expect(ramAllowsWarm(5 * GIB, 'android')).toBe(true);
    expect(ramAllowsWarm(5 * GIB - 1, 'android')).toBe(false);
    expect(ramAllowsWarm(3.5 * GIB, 'ios')).toBe(true);
    expect(ramAllowsWarm(3.5 * GIB - 1, 'ios')).toBe(false);
  });
  it('treats unknown memory or platform as no', () => {
    expect(ramAllowsWarm(null, 'android')).toBe(false);
    expect(ramAllowsWarm(undefined, 'ios')).toBe(false);
    expect(ramAllowsWarm(16 * GIB, 'web')).toBe(false);
  });
});

describe('isCheapNetwork', () => {
  it('accepts wifi and ethernet', () => {
    expect(isCheapNetwork(wifi)).toBe(true);
    expect(isCheapNetwork({ isConnected: true, type: 'ethernet', isConnectionExpensive: null })).toBe(true);
  });
  it('rejects cellular, offline and unknown links', () => {
    expect(isCheapNetwork({ isConnected: true, type: 'cellular', isConnectionExpensive: true })).toBe(false);
    expect(isCheapNetwork({ isConnected: true, type: 'cellular', isConnectionExpensive: false })).toBe(false);
    expect(isCheapNetwork({ isConnected: false, type: 'wifi', isConnectionExpensive: false })).toBe(false);
    expect(isCheapNetwork({ isConnected: true, type: 'unknown', isConnectionExpensive: null })).toBe(false);
  });
  it('accepts an unmetered non-cellular link such as vpn', () => {
    expect(isCheapNetwork({ isConnected: true, type: 'vpn', isConnectionExpensive: false })).toBe(true);
  });
});

describe('shouldWarmMap', () => {
  it('warms an eligible user on wifi', () => {
    expect(shouldWarmMap(eligible)).toBe(true);
  });
  it.each<[string, Partial<WarmGateInputs>]>([
    ['signed out', { signedIn: false }],
    ['no active crew', { hasActiveCrew: false }],
    ['low RAM', { ramOk: false }],
    ['OS low power', { osLowPower: true }],
    ['festival low power', { festivalLowPower: true }],
    ['offline without an archive', { offline: true }],
    ['cellular without an archive', { network: { isConnected: true, type: 'cellular', isConnectionExpensive: true } }],
  ])('does not warm when %s', (_name, patch) => {
    expect(shouldWarmMap({ ...eligible, ...patch })).toBe(false);
  });
  it('warms offline or on cellular when the archive is on disk', () => {
    expect(shouldWarmMap({ ...eligible, archiveCached: true, offline: true })).toBe(true);
    expect(shouldWarmMap({ ...eligible, archiveCached: true, network: { isConnected: true, type: 'cellular', isConnectionExpensive: true } })).toBe(true);
  });
  it('never warms a guest, a weak phone or low power even with the archive on disk', () => {
    expect(shouldWarmMap({ ...eligible, archiveCached: true, signedIn: false })).toBe(false);
    expect(shouldWarmMap({ ...eligible, archiveCached: true, ramOk: false })).toBe(false);
    expect(shouldWarmMap({ ...eligible, archiveCached: true, osLowPower: true })).toBe(false);
  });
});

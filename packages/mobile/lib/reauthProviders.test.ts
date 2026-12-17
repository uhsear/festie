import { describe, expect, it } from 'vitest';
import { reauthProvidersFor } from './reauthProviders';

describe('reauthProvidersFor', () => {
  it('keeps Discord, so a Discord-only account can re-confirm', () => {
    expect(reauthProvidersFor(['discord'], 'ios')).toEqual(['discord']);
    expect(reauthProvidersFor(['discord'], 'android')).toEqual(['discord']);
    expect(reauthProvidersFor(['google', 'discord'], 'android')).toEqual(['google', 'discord']);
  });

  it('hides Apple on Android only', () => {
    expect(reauthProvidersFor(['apple', 'discord'], 'android')).toEqual(['discord']);
    expect(reauthProvidersFor(['apple', 'discord'], 'ios')).toEqual(['apple', 'discord']);
  });

  it('drops Discord only when the device cannot run it', () => {
    expect(reauthProvidersFor(['google', 'discord'], 'ios', false)).toEqual(['google']);
    expect(reauthProvidersFor(['discord'], 'ios', false)).toEqual([]);
  });
});

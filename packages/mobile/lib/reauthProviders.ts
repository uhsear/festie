import type { ProviderName } from '@festie/shared/types';

/**
 * Providers this device can use to re-confirm. Apple sign-in does not run in the Android app. Discord
 * re-confirms through an in-app browser session, so it needs only secure random numbers (`discordOk`).
 */
export function reauthProvidersFor(linked: ProviderName[], platform: string, discordOk = true): ProviderName[] {
  const onDevice = platform === 'android' ? linked.filter((p) => p !== 'apple') : linked;
  return discordOk ? onDevice : onDevice.filter((p) => p !== 'discord');
}

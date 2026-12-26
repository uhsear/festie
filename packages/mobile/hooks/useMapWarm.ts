import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import * as Battery from 'expo-battery';
import * as Device from 'expo-device';
import { useNetInfo } from '@react-native-community/netinfo';
import { useAuthStore, useCrewStore, useFestivalDataStore, useFestivalModeStore, useUIStore } from '@festie/shared/stores';
import { hasOfflineBasemap } from '@festie/shared/utils';
import { basemapCacheInfo } from '../lib/basemapCache';
import { ramAllowsWarm, shouldWarmMap } from '../lib/mapWarm';

export function useOsLowPower(): boolean {
  const [lowPower, setLowPower] = useState(false);
  useEffect(() => {
    let active = true;
    Battery.isLowPowerModeEnabledAsync()
      .then((on) => active && setLowPower(on === true))
      .catch(() => {});
    const sub = Battery.addLowPowerModeListener(({ lowPowerMode }) => active && setLowPower(lowPowerMode === true));
    return () => {
      active = false;
      sub.remove();
    };
  }, []);
  return lowPower;
}

/** True when the Map tab may mount at idle: signed in, in a crew, capable, charged, and on a cheap link or local tiles. */
export function useMapWarmGate(): boolean {
  const signedIn = useAuthStore((s) => !!s.user);
  const hasActiveCrew = useCrewStore((s) => !!s.activeCrew);
  const festivalLowPower = useFestivalModeStore((s) => s.lowPowerMode);
  const offlineMode = useUIStore((s) => s.offlineMode);
  const mapConfig = useFestivalDataStore((s) => s.currentFestival?.mapConfig);
  const pmtilesUrl = hasOfflineBasemap(mapConfig) ? mapConfig.offlineBasemap.pmtilesUrl : null;
  const osLowPower = useOsLowPower();
  const net = useNetInfo();
  return shouldWarmMap({
    signedIn,
    hasActiveCrew,
    ramOk: ramAllowsWarm(Device.totalMemory, Platform.OS),
    osLowPower,
    festivalLowPower,
    offline: offlineMode || net.isConnected === false,
    archiveCached: basemapCacheInfo(pmtilesUrl).cached,
    network: {
      isConnected: net.isConnected,
      type: net.type,
      isConnectionExpensive: net.details && 'isConnectionExpensive' in net.details ? net.details.isConnectionExpensive : null,
    },
  });
}

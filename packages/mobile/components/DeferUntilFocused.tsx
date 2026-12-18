import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { makeStyles } from '../hooks/useTokens';

const WARM_UP_MS = 2500;

// The bare native screen is light, so the wait shows the themed background instead of a white flash.
const useStyles = makeStyles((t) => ({ pending: { flex: 1, backgroundColor: t.colors.bg.primary } }));

/**
 * Native tabs mount every screen at launch. This renders an empty themed view until the tab is first focused, so a tab
 * nobody opened costs no JS or native views. `warmUp` also mounts it 2.5 s after launch, once the JS thread is idle,
 * for tabs whose effects (refresh, push status) must not wait for a visit.
 */
export default function DeferUntilFocused({ warmUp, children }: { warmUp?: boolean; children: ReactNode }) {
  const styles = useStyles();
  const [seen, setSeen] = useState(false);
  useFocusEffect(useCallback(() => setSeen(true), []));
  useEffect(() => {
    if (!warmUp) return;
    let idle: number | undefined;
    const timer = setTimeout(() => {
      idle = requestIdleCallback(() => setSeen(true), { timeout: 1000 });
    }, WARM_UP_MS);
    return () => {
      clearTimeout(timer);
      if (idle !== undefined) cancelIdleCallback(idle);
    };
  }, [warmUp]);
  return seen ? <>{children}</> : <View style={styles.pending} />;
}

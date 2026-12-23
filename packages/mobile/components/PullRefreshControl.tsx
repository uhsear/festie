import { useState } from 'react';
import { RefreshControl, type RefreshControlProps } from 'react-native';
import { useTokens } from '../hooks/useTokens';

interface Props extends Omit<RefreshControlProps, 'refreshing' | 'onRefresh'> {
  /** Settles when the reload is done; the caller handles its errors. */
  onRefresh: () => Promise<unknown>;
}

/**
 * Pull to refresh whose spinner follows the gesture only. Tied to a store's loading flag, a background
 * load makes iOS open an empty band above the list and close it again, which moves everything below.
 */
export default function PullRefreshControl({ onRefresh, ...rest }: Props) {
  const t = useTokens();
  const [pulling, setPulling] = useState(false);
  const onPull = async () => {
    setPulling(true);
    try {
      await onRefresh();
    } finally {
      setPulling(false);
    }
  };
  return (
    <RefreshControl
      // On Android, ScrollView adds its `style` and children to this element.
      {...rest}
      refreshing={pulling}
      onRefresh={onPull}
      tintColor={t.colors.accent.aqua}
      colors={[t.colors.accent.aqua]}
      progressBackgroundColor={t.colors.bg.secondary}
    />
  );
}

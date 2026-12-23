import { useState } from 'react';
import { View, Text } from 'react-native';
import { useCrewStore, useUIStore } from '@festie/shared/stores';
import { mapErrorToUserMessage } from '@festie/shared/services';
import { COPY } from '@festie/shared/constants';
import { makeStyles, typeStyle, MAX_FONT_SCALE } from '../hooks/useTokens';
import AppSwitch from './AppSwitch';

interface CrewLockRowProps {
  crewId: string;
}

/** Owner "Lock crew" switch under Manage. The server enforces the lock, this is only the control. */
export default function CrewLockRow({ crewId }: CrewLockRowProps) {
  const styles = useStyles();
  const locked = useCrewStore((s) => (s.activeCrew?.id === crewId ? !!s.activeCrew.inviteLocked : false));
  const setCrewLocked = useCrewStore((s) => s.setCrewLocked);
  const [busy, setBusy] = useState(false);

  const onChange = async (next: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      await setCrewLocked(crewId, next);
      useUIStore.getState().showToast(next ? COPY.crewLock.locked : COPY.crewLock.unlocked);
    } catch (err) {
      useUIStore.getState().showToast(mapErrorToUserMessage(err, COPY.crewLock.failed), { kind: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const hint = locked ? COPY.crewLock.hintOn : COPY.crewLock.hintOff;

  return (
    <View style={styles.row}>
      <View style={styles.text}>
        <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {COPY.crewLock.label}
        </Text>
        <Text style={styles.hint} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {hint}
        </Text>
      </View>
      <AppSwitch
        value={locked}
        onValueChange={onChange}
        disabled={busy}
        accessibilityLabel={COPY.crewLock.label}
        accessibilityHint={hint}
      />
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: t.spacing[2],
    minHeight: 44,
    padding: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
  },
  text: {
    flex: 1,
    minWidth: 160,
    gap: t.spacing[1],
  },
  label: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
  },
  hint: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
    flexShrink: 1,
  },
}));

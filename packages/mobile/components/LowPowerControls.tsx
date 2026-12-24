import { View, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFestivalModeStore, useUIStore } from '@festie/shared/stores';
import AppSwitch from './AppSwitch';
import { LOW_POWER_COPY } from '@festie/shared/constants';
import { useTokens, makeStyles, typeStyle, iconSize } from '../hooks/useTokens';

/**
 * Low-power mode controls (mobile mirror of the web quick-win), wired
 * to the SHARED `festivalModeStore.lowPowerMode` flag (persisted). Battery is a
 * paired constraint with no-signal at a festival, so when ON, consumers gate
 * expensive/battery-hungry features (live-location auto-share, aggressive
 * polling) while keeping essentials (set reminders, meeting pins).
 *
 * Two exports:
 *  - `LowPowerToggle` — the labelled Switch row (lives on the Account screen's
 *    Offline and data section). Copy comes from
 *    the shared LOW_POWER_COPY so web and mobile use one name.
 *  - `LowPowerIndicator` — a compact "Saving battery" chip rendered wherever a gated
 *    feature would otherwise run, so the user knows WHY it's quiet.
 */
export function LowPowerToggle() {
  const t = useTokens();
  const styles = useStyles();
  const lowPowerMode = useFestivalModeStore((s) => s.lowPowerMode);
  const setLowPowerMode = useFestivalModeStore((s) => s.setLowPowerMode);

  return (
    <View style={styles.row}>
      <View style={styles.rowLead}>
        <View style={styles.rowIcon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Ionicons
            name="battery-half-outline"
            size={iconSize.md}
            color={lowPowerMode ? t.colors.accent.amber : t.colors.text.secondary}
          />
        </View>
        <View style={styles.rowBody}>
          <Text style={styles.rowTitle}>{LOW_POWER_COPY.name}</Text>
          <Text style={styles.rowHint}>{LOW_POWER_COPY.hint}</Text>
        </View>
      </View>
      <AppSwitch
        tone="amber"
        value={lowPowerMode}
        onValueChange={setLowPowerMode}
        accessibilityLabel={LOW_POWER_COPY.name}
      />
    </View>
  );
}

/**
 * Daylight switch for the day-of screen. Guests reach Festival Mode but not the
 * Account preferences (their Account tab is the sign-in screen), and direct sun
 * is exactly where this screen gets used.
 */
export function DaylightToggle() {
  const t = useTokens();
  const styles = useStyles();
  const daylight = useUIStore((s) => s.theme) === 'daylight';
  const setTheme = useUIStore((s) => s.setTheme);

  return (
    <View style={styles.row}>
      <View style={styles.rowLead}>
        <View style={styles.rowIcon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Ionicons name="sunny-outline" size={iconSize.md} color={daylight ? t.colors.accent.aqua : t.colors.text.secondary} />
        </View>
        <View style={styles.rowBody}>
          <Text style={styles.rowTitle}>Light mode</Text>
          <Text style={styles.rowHint}>Easier to read in bright sun</Text>
        </View>
      </View>
      <AppSwitch
        value={daylight}
        onValueChange={(v) => setTheme(v ? 'daylight' : 'stage')}
        accessibilityLabel="Light mode"
      />
    </View>
  );
}

/**
 * Compact "Saving battery" status chip. Renders nothing when low-power mode is off,
 * so callers can drop it inline next to (or in place of) a gated feature.
 */
export function LowPowerIndicator() {
  const t = useTokens();
  const styles = useStyles();
  const lowPowerMode = useFestivalModeStore((s) => s.lowPowerMode);

  if (!lowPowerMode) return null;

  return (
    <View style={styles.chip} accessible accessibilityRole="text" accessibilityLabel={LOW_POWER_COPY.chipSpoken}>
      <Ionicons name="battery-half-outline" size={iconSize.xs} color={t.colors.accent.amber} />
      <Text style={styles.chipText} numberOfLines={1}>
        {LOW_POWER_COPY.chip}
      </Text>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.spacing[3],
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    minHeight: 52,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.card,
  },
  rowLead: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: t.spacing[3],
    flex: 1,
  },
  rowIcon: {
    width: 24,
    alignItems: 'center',
  },
  rowBody: {
    flex: 1,
    gap: t.spacing[1],
  },
  rowTitle: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  rowHint: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
    alignSelf: 'flex-start',
    paddingHorizontal: t.spacing[2],
    paddingVertical: t.spacing[1],
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.amberAlpha[12],
    borderWidth: 1,
    borderColor: t.colors.accent.amber,
  },
  chipText: {
    ...typeStyle('caption', 700),
    color: t.colors.accent.amber,
  },
}));

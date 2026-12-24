import { useState, type ReactNode } from 'react';
import { View, Text, type StyleProp, type ViewStyle } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  artistDisplayName,
  fmtZonedClock,
  formatGapLength,
  type CrewTogether,
  type FreeSlot,
} from '@festie/shared/utils';
import { useFestivalReadOnly, type CrewCompareColumn } from '@festie/shared/hooks';
import { useTokens, makeStyles, typeStyle, MAX_FONT_SCALE } from '../hooks/useTokens';
import AppPressable from './AppPressable';
import Button from './Button';
import { artistOpenActions } from './ArtistName';

interface Props {
  columns: CrewCompareColumn[];
  freeTogether: FreeSlot[];
  together: CrewTogether[];
  timeZone: string | undefined;
  style?: StyleProp<ViewStyle>;
}

const LIMIT = 3;

/** Shows the first few entries of a long list, with a disclosure for the rest. */
function Limited<T>({ items, label, children }: { items: T[]; label: string; children: (shown: T[]) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const capped = items.length > LIMIT;
  return (
    <>
      {children(capped && !open ? items.slice(0, LIMIT) : items)}
      {capped ? (
        <Button
          label={open ? `Show fewer ${label}` : `Show all ${items.length} ${label}`}
          variant="ghost"
          size="sm"
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen(!open)}
        />
      ) : null}
    </>
  );
}

/**
 * One closed row above Compare's grid. Open, it lists the times when nobody in
 * the crew has a pick and the sets it can share.
 */
export default function CrewCompareSummary({ columns, freeTogether, together, timeZone, style }: Props) {
  const styles = useStyles();
  const t = useTokens();
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const readOnly = useFestivalReadOnly();
  const names = (ids: string[]) =>
    ids
      .map((id) => columns.find((c) => c.profileId === id))
      .map((c) => (c?.isMe ? 'You' : (c?.name ?? 'Crew member')))
      .join(', ');

  if (freeTogether.length === 0 && together.length === 0) return null;
  const heading =
    together.length === 0 ? 'Free times' : freeTogether.length === 0 ? 'Sets together' : 'Free times and sets together';

  return (
    <View style={[styles.card, style]}>
      <AppPressable
        style={styles.toggle}
        onPress={() => setOpen(!open)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={heading}
        accessibilityState={{ expanded: open }}
      >
        <Text style={styles.heading} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {heading}
        </Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={t.iconSize.sm} color={t.colors.text.secondary} />
      </AppPressable>
      {open ? (
        <View style={styles.body}>
          {freeTogether.length > 0 ? (
            <View style={styles.section}>
              <Text style={styles.heading} maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityRole="header">
                Everyone free
              </Text>
              <Limited items={freeTogether} label="free times">
                {(shown) => (
                  <View style={styles.chips}>
                    {shown.map((slot) => (
                      <Text key={slot.startMs} style={styles.chip} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                        {`${fmtZonedClock(slot.startMs, timeZone)} – ${fmtZonedClock(slot.endMs, timeZone)} · ${formatGapLength(slot.minutes)}`}
                      </Text>
                    ))}
                  </View>
                )}
              </Limited>
              {readOnly ? null : (
                <Button
                  label="Add meeting point"
                  variant="secondary"
                  size="sm"
                  onPress={() => router.push({ pathname: '/(tabs)/crew', params: { tab: 'find' } })}
                />
              )}
            </View>
          ) : null}
          {together.length > 0 ? (
            <View style={styles.section}>
              <Text style={styles.heading} maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityRole="header">
                Sets together
              </Text>
              <Limited items={together} label="sets">
                {(shown) =>
                  shown.map((item) => (
                    <AppPressable
                      key={item.set.id}
                      style={styles.togetherRow}
                      onPress={() => router.push(`/set/${item.set.id}`)}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityHint="Opens the set."
                      {...artistOpenActions(item.set)}
                    >
                      <Text style={styles.rowText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                        {`${artistDisplayName(item.set)} · ${fmtZonedClock(item.startMs, timeZone)} · ${names(item.memberIds)}`}
                      </Text>
                    </AppPressable>
                  ))
                }
              </Limited>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  card: {
    marginBottom: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.glass.border,
    backgroundColor: t.colors.bg.card,
    overflow: 'hidden',
  },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.spacing[2],
    minHeight: 44,
    paddingHorizontal: t.spacing[3],
  },
  body: {
    padding: t.spacing[3],
    paddingTop: t.spacing[1],
    gap: t.spacing[4],
  },
  section: {
    gap: t.spacing[2],
    alignItems: 'flex-start',
  },
  rowText: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  heading: {
    ...typeStyle('label', 700),
    color: t.colors.text.primary,
  },
  togetherRow: {
    alignSelf: 'stretch',
    minHeight: 44,
    justifyContent: 'center',
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[2],
  },
  chip: {
    ...typeStyle('caption', 700),
    color: t.colors.text.primary,
    paddingHorizontal: t.spacing[2],
    paddingVertical: t.spacing[1],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    overflow: 'hidden',
  },
}));

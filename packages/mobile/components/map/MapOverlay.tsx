import type { ReactNode } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import { MAP_COPY } from '@festie/shared/utils';
import { makeStyles, typeStyle, useTokens } from '../../hooks/useTokens';
import Button from '../Button';
import IconButton from '../IconButton';

interface MapStateProps {
  phase: 'loading' | 'ready' | 'failed';
  onRetry: () => void;
  /** What the header and the dock take from the map, so the words stand in the free part. */
  top?: number;
  bottom?: number;
}

/** Over the map until its first picture is there, and when there will be none. */
export function MapState({ phase, onRetry, top = 0, bottom = 0 }: MapStateProps) {
  const t = useTokens();
  const s = useStyles();
  if (phase === 'ready') return null;
  const free = { paddingTop: top, paddingBottom: bottom };
  if (phase === 'loading') {
    return (
      <View
        style={[s.over, free]}
        pointerEvents="none"
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={MAP_COPY.loading}
        accessibilityLiveRegion="polite"
      >
        <ActivityIndicator color={t.colors.accent.aqua} />
        <Text style={s.words} importantForAccessibility="no">
          {MAP_COPY.loading}
        </Text>
      </View>
    );
  }
  return (
    <View style={[s.over, free]} accessibilityRole="alert">
      <Ionicons name="warning-outline" size={t.iconSize.lg} color={t.colors.accent.amber} />
      <Text style={s.words}>{MAP_COPY.loadError}</Text>
      <Button label={RETRY_LABEL} variant="secondary" onPress={onRetry} />
    </View>
  );
}

/** Your own dot, from the round button over the map. */
export function LocateButton({ located, busy, onPress }: { located: boolean; busy: boolean; onPress: () => void }) {
  const t = useTokens();
  return (
    <IconButton
      floating
      testID="map-locate"
      label={MAP_COPY.showMyLocation}
      accessibilityState={{ busy }}
      onPress={onPress}
      sign={(size, color) =>
        busy ? (
          <ActivityIndicator size="small" color={t.colors.accent.aqua} />
        ) : (
          <Ionicons name={located ? 'locate' : 'locate-outline'} size={size} color={located ? t.colors.accent.aqua : color} />
        )
      }
    />
  );
}

/** A short note over the map that needs no tap. */
export function MapNote({ children }: { children: ReactNode }) {
  const s = useStyles();
  return (
    <View style={s.note} accessible accessibilityLiveRegion="polite">
      <View style={s.ring} />
      <Text style={s.noteText}>{children}</Text>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  over: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.spacing[3],
    paddingHorizontal: t.spacing[6],
    backgroundColor: t.colors.bg.primary,
  },
  words: {
    ...typeStyle('body'),
    color: t.colors.text.secondary,
    textAlign: 'center',
  },
  note: {
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    paddingHorizontal: t.spacing[3],
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.edge,
    backgroundColor: t.colors.bg.card,
  },
  ring: {
    width: 8,
    height: 8,
    borderRadius: t.radii.pill,
    borderWidth: 2,
    borderColor: t.colors.accent.amber,
  },
  noteText: {
    ...typeStyle('caption', 500),
    color: t.colors.text.primary,
    flexShrink: 1,
  },
}));

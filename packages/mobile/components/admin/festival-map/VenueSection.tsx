import { View, Text } from 'react-native';
import AppPressable from '../../AppPressable';
import SectionLabel from '../../SectionLabel';
import { LabeledTextInput } from '..';
import type { Dispatch, SetStateAction } from 'react';
import type { ArmedTarget, FarPoint, Vertex } from '@festie/shared/utils';
import FarPointNote from './FarPointNote';
import { useStyles } from './styles';

interface VenueSectionProps {
  applyVenueText: () => void;
  armVenue: () => void;
  armed: ArmedTarget;
  far: FarPoint | null;
  onSwap: (coord: Vertex) => void;
  setVenueError: Dispatch<SetStateAction<string | null>>;
  setVenueText: Dispatch<SetStateAction<string>>;
  venue: { latitude: number; longitude: number; } | null;
  venueError: string | null;
  venueText: string;
}

export default function VenueSection({
  applyVenueText,
  armVenue,
  armed,
  far,
  onSwap,
  setVenueError,
  setVenueText,
  venue,
  venueError,
  venueText,
}: VenueSectionProps) {
  const styles = useStyles();
  return (
    <>
      <SectionLabel>Venue</SectionLabel>
      <View style={styles.card}>
        <Text style={styles.emptyHint}>
          {venue
            ? `The map and weather use ${venue.latitude.toFixed(5)}, ${venue.longitude.toFixed(5)}.`
            : "No venue point yet. Festie looks up the location when you save the festival. If it can't find it, set the venue here."}
        </Text>
        <AppPressable
          onPress={armVenue}
          style={[styles.armBtn, styles.zoneStartBtn, armed?.kind === 'venue' ? styles.armBtnActive : null]}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityState={{ selected: armed?.kind === 'venue' }}
          accessibilityLabel={armed?.kind === 'venue' ? 'Cancel setting the venue' : 'Set the venue on the map'}
        >
          <Text style={[styles.armBtnText, armed?.kind === 'venue' ? styles.armBtnTextActive : null]}>
            {armed?.kind === 'venue' ? 'Cancel' : 'Set on map'}
          </Text>
        </AppPressable>
        <LabeledTextInput
          label="Venue coordinates"
          value={venueText}
          onChangeText={(v) => {
            setVenueText(v);
            setVenueError(null);
          }}
          placeholder="e.g. 28.53834, -81.37923"
          autoCapitalize="none"
          error={venueError}
          onSubmitEditing={applyVenueText}
        />
        <AppPressable
          onPress={applyVenueText}
          disabled={venueText.trim() === ''}
          style={[styles.armBtn, styles.zoneStartBtn, venueText.trim() === '' ? styles.btnDisabled : null]}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Use these coordinates as the venue"
        >
          <Text style={styles.armBtnText}>Use</Text>
        </AppPressable>
        <FarPointNote far={far} onSwap={onSwap} />
      </View>
    </>
  );
}

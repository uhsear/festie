import { Image, Linking, Text, View } from 'react-native';
import AppPressable from './AppPressable';
import { useStyles as usePillStyles } from './ArtistLinkPill';
import {
  SPOTIFY_HOME_URL,
  SPOTIFY_LISTEN_LABEL,
  SPOTIFY_MIN_LOGO_WIDTH_PX,
  isSafeExternalUrl,
} from '@festie/shared/utils';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { makeStyles, typeStyle, MAX_FONT_SCALE } from '../hooks/useTokens';

// The official Spotify full logo (icon and wordmark), scaled down only, from developer.spotify.com/documentation/design.
const LOGO_WHITE = require('../assets/spotify/Spotify_Full_Logo_RGB_White.png');
const LOGO_BLACK = require('../assets/spotify/Spotify_Full_Logo_RGB_Black.png');
const LOGO_WIDTH = Math.max(SPOTIFY_MIN_LOGO_WIDTH_PX, 80);
const LOGO_HEIGHT = Math.round((LOGO_WIDTH * 225.25) / 823.46);

/**
 * "Listen on Spotify" with the Spotify logo, linking to the artist's Spotify page. Shown wherever Spotify
 * photos or genres show (Spotify Developer Policy II.4; rules in @festie/shared spotifyAttribution). Never
 * sits on top of artwork. White logo on the stage theme, black on daylight. `pill` draws it as an artist link,
 * for the sheets where it is the way to listen; among genre chips it stays a plain credit.
 */
export default function SpotifyAttribution({ href, pill = false }: { href: string; pill?: boolean }) {
  const styles = useStyles();
  const pillStyles = usePillStyles();
  const daylight = useUIStore((s) => s.theme) === 'daylight';
  return (
    <AppPressable
      style={pill ? [pillStyles.pill, styles.pillOwnWidth] : styles.row}
      onPress={() => Linking.openURL(isSafeExternalUrl(href) ? href : SPOTIFY_HOME_URL).catch(() => {})}
      accessibilityRole="link"
      accessibilityLabel={SPOTIFY_LISTEN_LABEL}
    >
      <Text style={pill ? pillStyles.text : styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {SPOTIFY_LISTEN_LABEL.replace(/ Spotify$/, '')}
      </Text>
      <View accessible={false}>
        <Image
          source={daylight ? LOGO_BLACK : LOGO_WHITE}
          style={{ width: LOGO_WIDTH, height: LOGO_HEIGHT }}
          resizeMode="contain"
          accessibilityIgnoresInvertColors
        />
      </View>
    </AppPressable>
  );
}

const _label = typeStyle('caption', 600);

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: t.spacing[2],
    minHeight: 44,
  },
  pillOwnWidth: {
    alignSelf: 'flex-start' as const,
    gap: t.spacing[2],
  },
  label: {
    ..._label,
    color: t.colors.text.secondary,
    textTransform: 'uppercase' as const,
    letterSpacing: (_label.fontSize ?? 12) * 0.04,
  },
}));

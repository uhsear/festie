import { useState } from 'react';
import { View, Text, Image } from 'react-native';
import { AVATAR_SIZE_PX } from '@festie/shared/constants';
import {
  FESTIE_ORIGIN,
  absoluteAvatarUrl,
  avatarInk,
  getAvatarColor,
  getInitials,
  normalizeIdentityName,
} from '@festie/shared/utils';
import { faceLabel } from '@festie/shared/utils/faceLabel';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { spotifySmallImage } from '../lib/spotifyImage';

export type FaceSize = 24 | 32 | 40 | 56;

interface AvatarProps {
  /** Display name; drives the deterministic fallback color + initials. */
  name?: string;
  /** Avatar image URL, absolute or the site-relative path the server sends. When absent, renders the initials fallback. */
  image?: string | null;
  /** 24 in a stack or a line, 32 on the map, 40 in a row, 56 on a profile. The names are the old way to say it. */
  size?: FaceSize | Exclude<keyof typeof AVATAR_SIZE_PX, 'xxs'>;
  /** The position is old or unsure: a dashed ring without a fill. */
  old?: boolean;
  /** A ring outside the white rim: the stage a person stands at, or the ground under overlapping faces. */
  borderColor?: string;
  /**
   * Hide the avatar from screen readers. Set when the person's name is
   * already shown beside it, so the name is not read twice.
   */
  decorative?: boolean;
}

/** Letters per disc, the same steps as the web Avatar. */
const LETTERS: Record<FaceSize, 10 | 12 | 14 | 20> = { 24: 10, 32: 12, 40: 14, 56: 20 };
const letters = (sz: FaceSize) => ({ fontSize: LETTERS[sz] });

const disc = (sz: FaceSize) => ({ width: sz, height: sz, borderRadius: sz / 2, borderWidth: sz === 24 ? 1.5 : 2 });

// Avatars remount constantly (set cards, list rows); a photo that loaded once must not flash initials again.
const loadedImages = new Set<string>();

/** The last disc of a FaceStack: how many more people. */
export function FaceCount({ size, children }: { size: FaceSize; children: string }) {
  const styles = useStyles();
  return (
    <View style={[styles.avatar, styles.count, disc(size)]}>
      <Text style={[styles.initials, styles.countInk, letters(size)]} numberOfLines={1} maxFontSizeMultiplier={1}>
        {children}
      </Text>
    </View>
  );
}

/**
 * A circular avatar that mirrors the web Avatar: an image when available,
 * otherwise a deterministic colored circle with the person's initials. Color
 * and initials are derived from `name` via the same shared helpers the web app
 * uses, so an identity renders identically across platforms.
 */
export default function Avatar({
  name,
  image: imageUrl,
  size = 'sm',
  old = false,
  borderColor,
  decorative = false,
}: AvatarProps) {
  const t = useTokens();
  const styles = useStyles();
  const sz = typeof size === 'number' ? size : AVATAR_SIZE_PX[size];
  const image = absoluteAvatarUrl(imageUrl, FESTIE_ORIGIN);

  const normalizedName = normalizeIdentityName(name ?? undefined);
  const initials = getInitials(normalizedName);
  const { background: fallbackColor, color: initialsColor } = avatarInk(getAvatarColor(normalizedName));
  // Keyed by URL so a new image gets a fresh try; a dead URL falls back to initials.
  const [failedImage, setFailedImage] = useState<string | undefined>();
  // An artist photo renders as Spotify's small variant; if that fails, retry the original once before the initials.
  const [fullImage, setFullImage] = useState<string | undefined>();
  const showImage = !!image && !old && failedImage !== image;
  // Only triggers the re-render that drops the initials; loadedImages is what is read.
  const [, setLoadedImage] = useState<string | undefined>();
  const photoReady = showImage && loadedImages.has(image);
  const src = fullImage === image ? image : spotifySmallImage(image, sz);

  return (
    <View
      style={[
        styles.avatar,
        disc(sz),
        borderColor !== undefined && { boxShadow: `0 0 0 2px ${borderColor}` },
        old ? styles.old : { backgroundColor: photoReady ? t.colors.bg.secondary : fallbackColor },
      ]}
      accessible={!decorative}
      accessibilityElementsHidden={decorative}
      importantForAccessibility={decorative ? 'no-hide-descendants' : 'auto'}
      accessibilityRole="image"
      accessibilityLabel={faceLabel(normalizedName, old)}
    >
      {photoReady ? null : (
        <Text
          style={[styles.initials, letters(sz), { color: old ? t.colors.text.secondary : initialsColor }]}
          numberOfLines={1}
          // Initials are decoration (the name is the accessible label) and the circle is fixed-size.
          maxFontSizeMultiplier={1}
        >
          {initials}
        </Text>
      )}
      {showImage ? (
        <Image
          source={{ uri: src }}
          style={styles.image}
          resizeMode="cover"
          // onLoad fires as Android's default fade starts, so the initials would leave a bare disc under it.
          fadeDuration={0}
          onLoad={() => {
            loadedImages.add(image);
            setLoadedImage(image);
          }}
          onError={() => (src !== image ? setFullImage(image) : setFailedImage(image))}
        />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  // White rim with a thin dark line around it, so a face stands off a photo, the map and a light card alike.
  avatar: {
    borderColor: t.colors.text.onAccent,
    boxShadow: `0 0 0 1px ${t.colors.shade[6]}`,
    overflow: 'visible',
    alignItems: 'center',
    justifyContent: 'center',
  },
  old: {
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: t.colors.text.secondary,
    boxShadow: 'none',
  },
  count: {
    backgroundColor: t.colors.bg.primary,
  },
  countInk: {
    color: t.colors.text.primary,
  },
  image: {
    // Out of flow so it covers the initials instead of sitting beside them.
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    borderRadius: 9999,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: t.colors.outline.image,
  },
  initials: {
    // Use the weighted family (SpaceGrotesk_700Bold) rather than a raw
    // fontWeight — Android applies synthetic bold on top of an already-loaded
    // face which widens glyphs and clips the trailing character.
    // fontSize is set inline per avatar size; lineHeight is cleared so React
    // Native auto-sizes the line to the actual rendered fontSize.
    fontFamily: typeStyle('caption', 700).fontFamily,
  },
}));

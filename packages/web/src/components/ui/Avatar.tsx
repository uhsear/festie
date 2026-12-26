import { useState } from 'react';
import { getAvatarColor, getInitials, normalizeIdentityName } from '@festie/shared';
import { AVATAR_SIZE_PX } from '@festie/shared/constants/accountFirstLoadCopy';
import { faceLabel } from '@festie/shared/utils/faceLabel';
import { cn } from '../../lib/utils';
import { spotifySmallImage } from '../../lib/spotifyImage';
import { avatarInk } from '../../lib/avatarInk';

export type FaceSize = 24 | 32 | 40 | 56;

interface AvatarProps {
  name?: string;
  image?: string;
  /** 24 in a stack or a line, 32 on the map, 40 in a row, 56 on a profile. The names are the old way to say it. */
  size?: FaceSize | keyof typeof AVATAR_SIZE_PX;
  /** The position is old or unsure: a dashed ring without a fill. */
  old?: boolean;
  className?: string;
  /** Hide from screen readers; set when the name is already shown beside the avatar. */
  decorative?: boolean;
}

/** Disc and letters per size. 16 px is too small for letters. */
export const FACE_CLASS: Record<16 | FaceSize, string> = {
  16: 'w-4 h-4',
  24: 'w-6 h-6 text-[length:var(--font-size-10)]',
  32: 'w-8 h-8 text-[length:var(--font-size-12)]',
  40: 'w-10 h-10 text-[length:var(--font-size-14)]',
  56: 'w-14 h-14 text-xl',
};

/** White rim with a thin dark line around it, so a face stands off a photo, the map and a light card alike. */
const RIM_WIDTH: Partial<Record<16 | FaceSize, string>> = { 16: 'border', 24: 'border-[1.5px]' };
export const faceRim = (px: 16 | FaceSize) => cn(RIM_WIDTH[px] ?? 'border-2', 'border-white ring-1 ring-[var(--color-shade-6)]');

export default function Avatar({
  name = 'User',
  image,
  size = 'md',
  old = false,
  className,
  decorative = false,
}: AvatarProps) {
  const px = typeof size === 'number' ? size : AVATAR_SIZE_PX[size];
  const normalizedName = normalizeIdentityName(name);
  const label = faceLabel(normalizedName, old);
  const initials = getInitials(normalizedName);
  // Keyed by URL so a new image gets a fresh try; a dead URL falls back to initials.
  const [failedImage, setFailedImage] = useState<string | undefined>();
  // An artist photo renders as Spotify's small variant; if that fails, retry the original once before the initials.
  const [fullImage, setFullImage] = useState<string | undefined>();
  const showImage = !!image && !old && failedImage !== image;
  const src = fullImage === image ? image : spotifySmallImage(image, px);
  // Darken the generated background where needed so white initials clear WCAG AA
  // (fixed text-white failed on the lighter hues — axe color-contrast).
  const { background: bgColor, color: textColor } = avatarInk(getAvatarColor(normalizedName));
  const disc = cn('rounded-full', FACE_CLASS[px], old ? 'border-2 border-dashed border-text-secondary text-text-secondary' : faceRim(px));

  return (
    <div className={cn('relative inline-flex flex-shrink-0', className)}>
      {showImage ? (
        <img
          src={src}
          alt={decorative ? '' : label}
          // Reserves the space before the photo arrives, so a list of faces does not jump.
          width={px}
          height={px}
          loading="lazy"
          decoding="async"
          onError={() => (src !== image ? setFullImage(image) : setFailedImage(image))}
          className={cn('object-cover img-outline', disc)}
        />
      ) : (
        <div
          style={old ? undefined : { backgroundColor: bgColor, color: textColor }}
          {...(decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label })}
          // Drawn by CSS, not as text: inside a labelled button the letters would count as its visible label.
          data-letters={px === 16 ? undefined : initials}
          className={cn('flex-center font-bold before:content-[attr(data-letters)]', disc)}
        />
      )}
    </div>
  );
}

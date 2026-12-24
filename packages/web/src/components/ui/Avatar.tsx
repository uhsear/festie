import { useState } from 'react';
import { getAvatarColor, getInitials, normalizeIdentityName } from '@festie/shared';
import { AVATAR_SIZE_PX } from '@festie/shared/constants/accountFirstLoadCopy';
import { cn } from '../../lib/utils';
import { spotifySmallImage } from '../../lib/spotifyImage';
import { avatarInk } from '../../lib/avatarInk';

interface AvatarProps {
  name?: string;
  image?: string;
  size?: 'xxs' | 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
  /** Hide from screen readers; set when the name is already shown beside the avatar. */
  decorative?: boolean;
}

const sizeMap = {
  xxs: 'w-4 h-4',
  xs: 'w-6 h-6 text-xs',
  sm: 'w-8 h-8 text-sm',
  md: 'w-10 h-10 text-base',
  lg: 'w-14 h-14 text-lg',
};

// Intrinsic pixel dimensions that match sizeMap's Tailwind classes. Passed
// as HTML width/height attrs on <img> so the browser reserves layout space
// before the avatar URL resolves -- eliminates avatar-pop CLS in crew lists
// and member rows where 20+ avatars load in parallel.
const sizePx = AVATAR_SIZE_PX;

export default function Avatar({
  name = 'User',
  image,
  size = 'md',
  className,
  decorative = false,
}: AvatarProps) {
  const normalizedName = normalizeIdentityName(name);
  const initials = getInitials(normalizedName);
  // Keyed by URL so a new image gets a fresh try; a dead URL falls back to initials.
  const [failedImage, setFailedImage] = useState<string | undefined>();
  // An artist photo renders as Spotify's small variant; if that fails, retry the original once before the initials.
  const [fullImage, setFullImage] = useState<string | undefined>();
  const showImage = !!image && failedImage !== image;
  const src = fullImage === image ? image : spotifySmallImage(image, sizePx[size]);
  // Darken the generated background where needed so white initials clear WCAG AA
  // (fixed text-white failed on the lighter hues — axe color-contrast).
  const { background: bgColor, color: textColor } = avatarInk(getAvatarColor(normalizedName));

  return (
    <div className={cn('relative inline-flex flex-shrink-0', className)}>
      {showImage ? (
        <img
          src={src}
          alt={decorative ? '' : normalizedName}
          width={sizePx[size]}
          height={sizePx[size]}
          loading="lazy"
          decoding="async"
          onError={() => (src !== image ? setFullImage(image) : setFailedImage(image))}
          className={cn('rounded-full object-cover img-outline', sizeMap[size])}
        />
      ) : (
        <div
          style={{ backgroundColor: bgColor, color: textColor }}
          {...(decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': normalizedName })}
          className={cn('rounded-full flex-center font-semibold', sizeMap[size])}
        >
          {size === 'xxs' ? null : initials}
        </div>
      )}
    </div>
  );
}

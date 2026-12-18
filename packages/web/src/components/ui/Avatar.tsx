import { useEffect, useRef, useState } from 'react';
import { getAvatarColor, getInitials, normalizeIdentityName } from '@festie/shared';
import { AVATAR_SIZE_PX } from '@festie/shared/constants';
import { cn } from '../../lib/utils';
import { spotifySmallImage } from '../../lib/spotifyImage';
import { avatarInk } from '../../lib/avatarInk';

interface AvatarProps {
  name?: string;
  image?: string;
  size?: 'xxs' | 'xs' | 'sm' | 'md' | 'lg';
  showOnline?: boolean;
  isOnline?: boolean;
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

const dotSizeMap = {
  xxs: 'w-1 h-1',
  xs: 'w-1.5 h-1.5',
  sm: 'w-2 h-2',
  md: 'w-2.5 h-2.5',
  lg: 'w-3 h-3',
};

export default function Avatar({
  name = 'User',
  image,
  size = 'md',
  showOnline = false,
  isOnline = false,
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

  // R23: one-shot presence flip ring. Track prev isOnline value; when it
  // transitions false to true, briefly add the `status-dot-flipped` class to
  // the dot so its ::after pseudo runs the expand+fade keyframe exactly once.
  // The class is removed on animationend so the ring does not re-play on
  // subsequent renders. Reduce-motion: the global prefers-reduced-motion block
  // in animations.css collapses animation-duration to 0.01ms so no ring shows.
  const dotRef = useRef<HTMLDivElement>(null);
  const prevOnlineRef = useRef(isOnline);
  useEffect(() => {
    const wasOnline = prevOnlineRef.current;
    prevOnlineRef.current = isOnline;
    if (!showOnline || !isOnline || wasOnline) return;
    const el = dotRef.current;
    if (!el) return;
    el.classList.add('status-dot-flipped');
    const remove = () => el.classList.remove('status-dot-flipped');
    el.addEventListener('animationend', remove, { once: true });
    return () => el.removeEventListener('animationend', remove);
  }, [isOnline, showOnline]);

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

      {showOnline && (
        <div
          ref={dotRef}
          title={isOnline ? 'Online' : 'Offline'}
          className={cn(
            'absolute bottom-0 right-0 rounded-full border-2 border-bg-primary overflow-visible',
            dotSizeMap[size],
            // R6: ONLINE -> filled aqua dot; OFFLINE -> hollow muted ring, so the state
            // is a shape as well as a hue. No greens -- aqua = primary/positive.
            isOnline ? 'bg-accent-aqua' : 'bg-bg-primary !border-text-muted',
          )}
        />
      )}
      {showOnline && <span className="sr-only">{isOnline ? 'Online' : 'Offline'}</span>}
    </div>
  );
}

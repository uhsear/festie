import { useState } from 'react';
import type { Artist, FestivalSet } from '@festie/shared/types';
import ArtistName from './ArtistName';
import { spotifySmallImage } from '../../lib/spotifyImage';

interface Props {
  artistName: string;
  subtitle: string | null;
  primaryArtist: Artist | undefined;
  stageColor: string;
  /** Original set.artist for alt text fallback */
  setArtist: string | undefined;
  /** When given, the name renders as buttons that open the artist sheet, one per artist of a B2B set. */
  set?: FestivalSet;
  separator?: string;
}

/** The photo's rendered size (w-14), which picks the Spotify variant. */
const PHOTO_CSS_PX = 56;

export default function DetailArtistHeader({ artistName, subtitle, primaryArtist, stageColor, set, separator }: Props) {
  const [photoFailed, setPhotoFailed] = useState(false);
  // Renders at 56 px, so ask for Spotify's 320 px variant; on error retry the original once before hiding.
  const [fullPhoto, setFullPhoto] = useState(false);
  const photo = primaryArtist?.photo;
  const photoSrc = fullPhoto ? photo : spotifySmallImage(photo, PHOTO_CSS_PX);
  return (
    <div className="flex items-center gap-3 my-2">
      {primaryArtist && primaryArtist.photo && !photoFailed && (
        <div className="relative flex-shrink-0 rounded-full">
          {/* tint layer — safe with any CSS color format (hex, rgb, var()) */}
          <span
            className="absolute inset-0 rounded-full"
            style={{ background: stageColor, opacity: 0.1 }}
            aria-hidden="true"
          />
          <img
            src={photoSrc}
            alt=""
            className="relative w-14 h-14 rounded-full object-cover img-outline block"
            width={300}
            height={300}
            loading="lazy"
            decoding="async"
            onError={() => (photoSrc !== photo ? setFullPhoto(true) : setPhotoFailed(true))}
          />
        </div>
      )}
      <div className="min-w-0">
        <div className="type-heading text-text-primary">
          {set ? <ArtistName set={set} separator={separator} /> : artistName}
        </div>
        {subtitle && (
          <div className="text-[length:var(--font-size-14)] font-medium leading-[1.35] text-text-muted mt-1 overflow-hidden text-ellipsis [-webkit-line-clamp:4] [-webkit-box-orient:vertical] [display:-webkit-box] break-words">
            {subtitle}
          </div>
        )}
      </div>
    </div>
  );
}

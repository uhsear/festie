import { ChevronUp, Play } from 'lucide-react';
import type { SpotifyPreview, SpotifyPreviewStatus } from '@festie/shared/hooks';
import { SPOTIFY_LINK_COPY } from '@festie/shared/constants';
import Button from '../ui/Button';

interface Props {
  status: SpotifyPreviewStatus;
  preview: (SpotifyPreview & { label?: string }) | null;
  spotifyUrl: string;
  /** The page the Spotify logo above already links to. The same link is not repeated. */
  logoHref?: string;
  visible: boolean;
  /** Names the link for screen readers. */
  artistName?: string;
  onToggle: () => void;
}

const linkClass =
  'inline-flex items-center min-h-11 text-[length:var(--font-size-14)] text-accent-aqua no-underline hover:underline';

export default function DetailSpotifySection({ status, preview, spotifyUrl, logoHref, visible, onToggle, artistName }: Props) {
  const ready = status === 'ready';
  const open = ready && visible;
  return (
    <div className="my-2.5">
      {(ready || status === 'loading') && (
        <Button
          variant="secondary"
          size="sm"
          type="button"
          onClick={onToggle}
          isLoading={!ready}
          aria-expanded={open}
          icon={
            open ? (
              <ChevronUp className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Play className="w-4 h-4" aria-hidden="true" />
            )
          }
        >
          {open ? 'Hide player' : ready ? 'Listen' : 'Loading player'}
        </Button>
      )}
      {status === 'offline' && <p className="text-sm text-text-secondary">Listening needs signal.</p>}
      {open && preview?.embedUrl && (
        <div className="my-2.5 rounded-lg overflow-hidden">
          <iframe
            src={preview.embedUrl}
            width="100%"
            height="152"
            frameBorder="0"
            allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
            loading="lazy"
            title={`Spotify: ${preview.label || preview.trackName || preview.artistName || 'player'}`}
            className="block w-full rounded-lg"
          />
        </div>
      )}
      {spotifyUrl !== logoHref && (status === 'offline' || status === 'none' || open) && (
        <div>
          <a
            href={/^https?:/i.test(spotifyUrl) ? spotifyUrl : undefined}
            target="_blank"
            rel="noopener noreferrer"
            className={linkClass}
            aria-label={`${SPOTIFY_LINK_COPY.a11y(artistName || 'this artist')}, opens in new tab`}
          >
            {SPOTIFY_LINK_COPY.open} <span aria-hidden="true">↗</span>
          </a>
        </div>
      )}
    </div>
  );
}

import { useRef, type ChangeEvent } from 'react';
import { SITEPLAN_CORNER_COUNT, isHttpsUrl, type farMapPoints, type Vertex } from '@festie/shared/utils';
import Button from '../ui/Button';
import FarPointNote from './FarPointNote';
import MapCoordinateField from './MapCoordinateField';
import { COMPACT_INPUT_CLASS, PANEL_CLASS } from './adminStyles';

interface MapSiteplanPanelProps {
  url: string;
  opacity: number;
  committed: boolean;
  placing: boolean;
  draftCorners: Vertex[];
  uploading: boolean;
  uploadError: string | null;
  onFile: (e: ChangeEvent<HTMLInputElement>) => void;
  onUrlChange: (url: string) => void;
  onOpacityChange: (opacity: number) => void;
  onStartCorners: () => void;
  onUndoCorner: () => void;
  onApplyCorners: () => void;
  onCancelCorners: () => void;
  onRemoveOverlay: () => void;
  onApplyCoordinate: (coord: { latitude: number; longitude: number }) => void;
  /** The first corner in progress that lies far from the site. */
  farCorner: ReturnType<typeof farMapPoints>['draft'];
  onSwapCorner: (index: number, coord: Vertex) => void;
}

export default function MapSiteplanPanel({
  url: siteplanUrl,
  opacity: siteplanOpacity,
  committed: committedSiteplan,
  placing,
  draftCorners,
  uploading,
  uploadError,
  onFile,
  onUrlChange,
  onOpacityChange,
  onStartCorners,
  onUndoCorner,
  onApplyCorners,
  onCancelCorners,
  onRemoveOverlay,
  onApplyCoordinate,
  farCorner,
  onSwapCorner,
}: MapSiteplanPanelProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const urlInvalid = siteplanUrl.trim() !== '' && !isHttpsUrl(siteplanUrl);
  return (
  <div className={`${PANEL_CLASS} backdrop-blur-xl p-4 space-y-3`}>
    <h3 className="type-label text-text-primary">Site plan overlay</h3>
    <p className="text-xs text-text-muted">
      Upload the organizer’s site-plan image (PNG, JPEG or WebP, up to 10 MB), or paste an https link. Then mark the
      four corners: top-left, top-right, bottom-right, bottom-left. Got a PDF? Save the page as a PNG first.
    </p>
    <input
      ref={fileInputRef}
      type="file"
      accept="image/png,image/jpeg,image/webp"
      className="hidden"
      aria-label="Site-plan image file"
      onChange={(e) => void onFile(e)}
    />
    <Button variant="secondary" size="sm" disabled={uploading} onClick={() => fileInputRef.current?.click()}>
      {uploading ? 'Uploading…' : 'Upload image'}
    </Button>
    {uploadError && (
      <p className="text-xs text-[var(--color-text-danger)]" role="alert">
        {uploadError}
      </p>
    )}
    <input
      type="url"
      inputMode="url"
      aria-label="Site-plan image URL"
      aria-invalid={urlInvalid ? true : undefined}
      aria-describedby={urlInvalid ? 'siteplan-url-error' : undefined}
      placeholder="https://…/site-plan.png"
      value={siteplanUrl}
      onChange={(e) => onUrlChange(e.target.value)}
      maxLength={2048}
      className={`w-full ${COMPACT_INPUT_CLASS}`}
    />
    {urlInvalid && (
      <p id="siteplan-url-error" role="alert" className="text-xs text-[var(--color-text-danger)]">
        Image link must start with https://
      </p>
    )}

    {/* Corner placement */}
    {placing ? (
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-text-secondary">
          {draftCorners.length}/{SITEPLAN_CORNER_COUNT} corners
        </span>
        <button
          id="siteplan-undo-corner"
          type="button"
          onClick={onUndoCorner}
          disabled={draftCorners.length === 0}
          className="px-3 py-1.5 min-h-11 rounded-md text-xs font-medium border border-glass-border text-text-secondary hover:text-text-primary disabled:opacity-50"
        >
          Undo corner
        </button>
        <Button
          size="sm"
          onClick={onApplyCorners}
          disabled={draftCorners.length !== SITEPLAN_CORNER_COUNT || !isHttpsUrl(siteplanUrl)}
        >
          Apply corners
        </Button>
        <button
          type="button"
          onClick={onCancelCorners}
          className="px-3 py-1.5 min-h-11 rounded-md text-xs font-medium bg-accent-coral/20 text-[var(--color-coral-tint-text)] hover:bg-accent-coral/30"
        >
          Cancel
        </button>
      </div>
    ) : (
      <button
        type="button"
        onClick={onStartCorners}
        // Waiting corners block Save, so the way back to their Cancel button stays open without a valid link.
        disabled={!isHttpsUrl(siteplanUrl) && draftCorners.length === 0}
        className="px-3 py-1.5 min-h-11 rounded-md text-xs font-medium bg-accent-aqua/20 text-accent-aqua border border-transparent hover:bg-accent-aqua/30 disabled:opacity-50"
      >
        {committedSiteplan ? 'Re-place corners' : 'Set corners'}
      </button>
    )}

    {placing && (
      <FarPointNote
        far={farCorner}
        onSwap={(coord) => onSwapCorner(farCorner!.index, coord)}
        focusId={draftCorners.length < SITEPLAN_CORNER_COUNT ? 'siteplan-corner-coordinates' : 'siteplan-undo-corner'}
      />
    )}
    {placing && draftCorners.length < SITEPLAN_CORNER_COUNT && (
      <MapCoordinateField id="siteplan-corner-coordinates" label="Add corner by coordinates" onApply={onApplyCoordinate} />
    )}

    {/* Opacity slider — only meaningful once an overlay is committed. */}
    {committedSiteplan && (
      <div className="space-y-1">
        <label htmlFor="siteplan-opacity" className="text-xs text-text-secondary">
          Opacity: {Math.round(siteplanOpacity * 100)}%
        </label>
        <input
          id="siteplan-opacity"
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={siteplanOpacity}
          onChange={(e) => onOpacityChange(parseFloat(e.target.value))}
          className="w-full accent-accent-aqua"
        />
      </div>
    )}

    {committedSiteplan && (
      <div className="flex items-center gap-2 border-t border-glass-border pt-3">
        <span className="text-sm text-text-primary flex-1 truncate">
          Overlay set ({SITEPLAN_CORNER_COUNT} corners)
        </span>
        <button
          onClick={onRemoveOverlay}
          className="px-2 py-1 min-h-11 rounded-md bg-accent-coral/20 text-[var(--color-coral-tint-text)] hover:bg-accent-coral/30 transition-colors text-xs"
          aria-label="Remove site-plan overlay"
        >
          Remove
        </button>
      </div>
    )}
  </div>
  );
}

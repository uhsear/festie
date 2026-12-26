import type { AmenityType, FestivalMapConfig } from '@festie/shared/types';
import { AMENITY_PALETTE, amenityGlyph, humanizeAmenityType, type ArmedTarget, type FarPoint, type Vertex } from '@festie/shared/utils';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { cn } from '../../lib/utils';
import AmenityIcon from '../crew/crew-map/AmenityIcon';
import Button from '../ui/Button';
import FarPointNote from './FarPointNote';
import MapCoordinateField from './MapCoordinateField';
import MapNameInput from './MapNameInput';
import { COMPACT_INPUT_CLASS, PANEL_CLASS } from './adminStyles';

interface MapAmenitiesPanelProps {
  amenityTotal: number;
  amenityFeatures: NonNullable<NonNullable<FestivalMapConfig['amenities']>['features']>;
  label: string;
  armed: ArmedTarget;
  onLabelChange: (label: string) => void;
  onArm: (type: AmenityType) => void;
  onRename: (id: string, label: string) => void;
  onArmMove: (id: string) => void;
  onRemove: (id: string) => void;
  onApplyCoordinate: (coord: { latitude: number; longitude: number }) => void;
  /** The amenities that lie far from the site, by id. */
  far: Record<string, FarPoint>;
  onSwap: (id: string, coord: Vertex) => void;
}

export default function MapAmenitiesPanel({
  amenityTotal,
  amenityFeatures,
  label: amenityLabel,
  armed,
  onLabelChange,
  onArm,
  onRename,
  onArmMove,
  onRemove,
  onApplyCoordinate,
  far,
  onSwap,
}: MapAmenitiesPanelProps) {
  const theme = useUIStore((s) => s.theme);
  return (
  <div className={`${PANEL_CLASS} backdrop-blur-xl p-4 space-y-3`}>
    <h3 className="type-label text-text-primary">Amenities</h3>
    <p className="text-xs text-text-muted">
      Pick a type, optionally name it, then tap or click the map, or type coordinates, to drop it. {amenityTotal} placed.
    </p>
    <input
      type="text"
      aria-label="Amenity label (optional)"
      placeholder="Label (optional), for example North water station"
      value={amenityLabel}
      onChange={(e) => onLabelChange(e.target.value)}
      className={`w-full ${COMPACT_INPUT_CLASS}`}
    />
    <div className="flex flex-wrap gap-2">
      {AMENITY_PALETTE.map((type) => {
        const { color } = amenityGlyph(type, theme);
        const isArmed = armed?.kind === 'amenity' && armed.amenityType === type;
        return (
          <button
            key={type}
            onClick={() => onArm(type)}
            aria-pressed={isArmed}
            aria-label={`${isArmed ? 'Cancel placing' : 'Place'} ${humanizeAmenityType(type)}`}
            className={cn(
              'flex items-center gap-1.5 px-3 py-1 min-h-11 rounded-full border bg-bg-primary text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua',
              isArmed ? 'border-2' : 'border-glass-border hover:border-accent-aqua',
            )}
            style={isArmed ? { borderColor: color } : undefined}
          >
            <span
              className="w-6 h-6 rounded-full flex-center border border-border-input"
              style={{ backgroundColor: color }}
            >
              <AmenityIcon type={type} size={14} color="var(--text-on-light-accent)" />
            </span>
            <span className="text-text-primary">{humanizeAmenityType(type)}</span>
          </button>
        );
      })}
    </div>

    {armed?.kind === 'amenity' && <MapCoordinateField label="Place by coordinates" onApply={onApplyCoordinate} />}

    {amenityFeatures.length > 0 && (
      <div className="space-y-2 border-t border-glass-border pt-3">
        {amenityFeatures.map((f) => {
          const { color } = amenityGlyph(f.properties.amenityType, theme);
          // A cleared label would leave "Move" and "Remove" with no name.
          const name = f.properties.label.trim() || humanizeAmenityType(f.properties.amenityType);
          const moving = armed?.kind === 'move-amenity' && armed.id === f.properties.id;
          return (
            <div key={f.properties.id} className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="w-6 h-6 rounded-full flex-center border border-border-input shrink-0"
                style={{ backgroundColor: color }}
              >
                <AmenityIcon type={f.properties.amenityType} size={14} color="var(--text-on-light-accent)" />
              </span>
              <MapNameInput
                label={name}
                value={f.properties.label}
                onCommit={(v) => onRename(f.properties.id, v)}
              />
              <Button
                id={`amenity-move-${f.properties.id}`}
                variant="secondary"
                size="sm"
                aria-pressed={moving}
                aria-label={`${moving ? 'Cancel moving' : 'Move'} ${name}`}
                onClick={() => onArmMove(f.properties.id)}
              >
                {moving ? 'Cancel' : 'Move'}
              </Button>
              <button
                onClick={() => onRemove(f.properties.id)}
                className="px-2 py-1 min-h-11 rounded-md bg-accent-coral/20 text-[var(--color-coral-tint-text)] hover:bg-accent-coral/30 transition-colors text-xs"
                aria-label={`Remove ${name}`}
              >
                Remove
              </button>
            </div>
            <FarPointNote
              far={far[f.properties.id]}
              onSwap={(coord) => onSwap(f.properties.id, coord)}
              focusId={`amenity-${moving ? 'coordinates' : 'move'}-${f.properties.id}`}
            />
            {moving && (
              <MapCoordinateField
                id={`amenity-coordinates-${f.properties.id}`}
                label={`Move ${name} by coordinates`}
                onApply={onApplyCoordinate}
              />
            )}
            </div>
          );
        })}
      </div>
    )}
  </div>
  );
}

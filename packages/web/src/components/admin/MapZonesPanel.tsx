import { ZONE_PALETTE, type ArmedTarget, type extractZones, type farMapPoints, type Vertex } from '@festie/shared/utils';
import { cn } from '../../lib/utils';
import Button from '../ui/Button';
import FarPointNote from './FarPointNote';
import MapCoordinateField from './MapCoordinateField';
import MapNameInput from './MapNameInput';
import { COMPACT_INPUT_CLASS, PANEL_CLASS } from './adminStyles';

interface MapZonesPanelProps {
  zoneTotal: number;
  placedZones: ReturnType<typeof extractZones>;
  zoneLabel: string;
  zoneColor: string;
  drawing: boolean;
  draftVertices: Vertex[];
  armed: ArmedTarget;
  onZoneLabelChange: (label: string) => void;
  onZoneColorChange: (color: string) => void;
  onStartZone: () => void;
  onUndoVertex: () => void;
  onFinishZone: () => void;
  onCancelZone: () => void;
  onRename: (id: string, label: string) => void;
  onArmMove: (id: string) => void;
  onRemove: (id: string) => void;
  onApplyCoordinate: (coord: { latitude: number; longitude: number }) => void;
  /** The zones, and the first point being drawn, that lie far from the site. */
  far: Pick<ReturnType<typeof farMapPoints>, 'byId' | 'draft'>;
  onSwapVertex: (index: number, coord: Vertex) => void;
}

export default function MapZonesPanel({
  zoneTotal,
  placedZones,
  zoneLabel,
  zoneColor,
  drawing,
  draftVertices,
  armed,
  onZoneLabelChange,
  onZoneColorChange,
  onStartZone,
  onUndoVertex,
  onFinishZone,
  onCancelZone,
  onRename,
  onArmMove,
  onRemove,
  onApplyCoordinate,
  far,
  onSwapVertex,
}: MapZonesPanelProps) {
  return (
  <div className={`${PANEL_CLASS} backdrop-blur-xl p-4 space-y-3`}>
    <h3 className="type-label text-text-primary">Zones</h3>
    <p className="text-xs text-text-muted">
      Pick a color, name the area, then tap or click the map, or type coordinates, to drop points. Finish with 3 or more. {zoneTotal}{' '}
      drawn.
    </p>

    {/* Color presets + label input */}
    <input
      type="text"
      aria-label="Zone label"
      placeholder="Zone name, for example Camping"
      value={zoneLabel}
      onChange={(e) => onZoneLabelChange(e.target.value)}
      className={`w-full ${COMPACT_INPUT_CLASS}`}
    />
    <div className="flex flex-wrap gap-2">
      {ZONE_PALETTE.map((preset) => {
        const selected = zoneColor === preset.color;
        return (
          <button
            key={preset.color}
            type="button"
            onClick={() => {
              onZoneColorChange(preset.color);
              if (!zoneLabel.trim()) onZoneLabelChange(preset.label);
            }}
            aria-pressed={selected}
            aria-label={`Use ${preset.label} color`}
            className={cn(
              'flex items-center gap-1.5 px-3 py-1 min-h-11 rounded-full border bg-bg-primary text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua',
              selected ? 'border-2' : 'border-glass-border hover:border-accent-aqua',
            )}
            style={selected ? { borderColor: preset.color } : undefined}
          >
            <span
              className="w-5 h-5 rounded-full border border-border-input"
              style={{ backgroundColor: preset.color }}
              aria-hidden="true"
            />
            <span className="text-text-primary">{preset.label}</span>
          </button>
        );
      })}
    </div>

    {/* Draw controls */}
    {drawing ? (
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-text-secondary">
          {draftVertices.length} {draftVertices.length === 1 ? 'point' : 'points'}
        </span>
        <button
          type="button"
          onClick={onUndoVertex}
          disabled={draftVertices.length === 0}
          className="px-3 py-1.5 min-h-11 rounded-md text-xs font-medium border border-glass-border text-text-secondary hover:text-text-primary disabled:opacity-50"
        >
          Undo point
        </button>
        <Button size="sm" onClick={onFinishZone} disabled={draftVertices.length < 3}>
          Finish zone
        </Button>
        <button
          type="button"
          onClick={onCancelZone}
          className="px-3 py-1.5 min-h-11 rounded-md text-xs font-medium bg-accent-coral/20 text-[var(--color-coral-tint-text)] hover:bg-accent-coral/30"
        >
          Cancel
        </button>
      </div>
    ) : (
      <button
        type="button"
        onClick={onStartZone}
        className="px-3 py-1.5 min-h-11 rounded-md text-xs font-medium bg-accent-aqua/20 text-accent-aqua border border-transparent hover:bg-accent-aqua/30"
      >
        Draw a zone
      </button>
    )}
    {drawing && (
      <FarPointNote far={far.draft} onSwap={(coord) => onSwapVertex(far.draft!.index, coord)} focusId="zone-point-coordinates" />
    )}
    {drawing && <MapCoordinateField id="zone-point-coordinates" label="Add point by coordinates" onApply={onApplyCoordinate} />}

    {/* Placed zones list */}
    {placedZones.length > 0 && (
      <div className="space-y-2 border-t border-glass-border pt-3">
        {placedZones.map((z) => {
          const zoneName = z.label.trim() || 'zone';
          const moving = armed?.kind === 'move-zone' && armed.id === z.id;
          return (
          <div key={z.id} className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="w-5 h-5 rounded-full border border-border-input shrink-0"
              style={{ backgroundColor: z.color }}
              aria-hidden="true"
            />
            <MapNameInput label={zoneName} value={z.label} onCommit={(v) => onRename(z.id, v)} />
            <Button
              variant="secondary"
              size="sm"
              aria-pressed={moving}
              aria-label={`${moving ? 'Cancel moving' : 'Move'} ${zoneName}`}
              onClick={() => onArmMove(z.id)}
            >
              {moving ? 'Cancel' : 'Move'}
            </Button>
            <button
              onClick={() => onRemove(z.id)}
              className="px-2 py-1 min-h-11 rounded-md bg-accent-coral/20 text-[var(--color-coral-tint-text)] hover:bg-accent-coral/30 transition-colors text-xs"
              aria-label={`Remove ${zoneName}`}
            >
              Remove
            </button>
          </div>
          <FarPointNote far={far.byId[z.id]} />
          {moving && <MapCoordinateField label={`Move ${zoneName} by coordinates`} onApply={onApplyCoordinate} />}
          </div>
          );
        })}
      </div>
    )}
  </div>
  );
}

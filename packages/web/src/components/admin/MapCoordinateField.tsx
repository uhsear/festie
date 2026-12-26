import { useId, useState } from 'react';
import { parseLatLng, LAT_LNG_ERROR } from '@festie/shared/utils';
import Button from '../ui/Button';
import { COMPACT_INPUT_CLASS } from './adminStyles';

interface MapCoordinateFieldProps {
  label: string;
  onApply: (coord: { latitude: number; longitude: number }) => void;
  /** Id of the text field, for a caller that moves the focus to it. */
  id?: string;
}

/** Typed alternative to clicking the map, so keyboard and screen-reader users can place a point. */
export default function MapCoordinateField({ label, onApply, id: givenId }: MapCoordinateFieldProps) {
  const ownId = useId();
  const id = givenId ?? ownId;
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const apply = () => {
    const parsed = parseLatLng(text);
    if (!parsed) {
      setError(LAT_LNG_ERROR);
      return;
    }
    setError(null);
    setText('');
    onApply(parsed);
  };
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-xs text-text-secondary">
        {label}
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          type="text"
          placeholder="Latitude, longitude"
          value={text}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') apply();
          }}
          className={`flex-1 min-w-0 ${COMPACT_INPUT_CLASS}`}
        />
        <Button size="sm" onClick={apply} aria-label={`${label}: use these coordinates`}>
          Use coordinates
        </Button>
      </div>
      {error && (
        <p id={`${id}-error`} className="text-xs text-[var(--color-text-danger)]" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

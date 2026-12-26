// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import type { AmenityType } from '@festie/shared/types';
import { humanizeAmenityType, MAP_COPY, NEAREST_AMENITY_TYPES, nearestMissingCopy } from '@festie/shared/utils';
import Button from '../../ui/Button';
import AmenityIcon from './AmenityIcon';

interface Props {
  types: readonly AmenityType[];
  chosen: AmenityType | null;
  /** The festival is over: a chip only picks what to draw. */
  readOnly: boolean;
  /** The person asked for this kind, and the map has none. */
  missing: AmenityType | null;
  onChoose: (type: AmenityType) => void;
}

/** One kind of place at a time under the map of the crew page. Medical, Water and Restrooms also show the way to the nearest. */
export default function AmenityChips({ types, chosen, readOnly, missing, onChoose }: Props) {
  if (!types.length) return null;
  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={MAP_COPY.filterAmenities}>
        {types.map((type) => {
          const name = humanizeAmenityType(type);
          const nearest = !readOnly && NEAREST_AMENITY_TYPES.includes(type);
          return (
            <Button
              key={type}
              variant="quiet"
              on={chosen === type}
              icon={<AmenityIcon type={type} size={16} />}
              aria-label={nearest ? MAP_COPY.nearestWayLabel(name) : `Show ${name} on map`}
              onClick={() => onChoose(type)}
            >
              {name}
            </Button>
          );
        })}
      </div>
      {missing && (
        <div className="flex flex-col items-start gap-1 text-xs text-text-secondary">
          {/* The announcer of the map says it. */}
          <p>{nearestMissingCopy(missing)}</p>
          {missing === 'medical' && (
            <a href="tel:911" className="inline-flex min-h-11 items-center text-sm font-semibold text-accent-aqua underline">
              {MAP_COPY.call911}
            </a>
          )}
        </div>
      )}
    </>
  );
}

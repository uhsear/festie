// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { AMENITY_ICON_STROKE, amenityIconPath } from '@festie/shared/utils';
import type { AmenityType } from '@festie/shared/types';

interface AmenityIconProps {
  type: AmenityType;
  size: number;
  /** Any CSS colour, a token variable included. */
  color: string;
}

/** The shared map icon of an amenity type. Decorative: the text beside it names the type. */
export default function AmenityIcon({ type, size, color }: AmenityIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={AMENITY_ICON_STROKE}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
      aria-hidden="true"
    >
      <path d={amenityIconPath(type)} />
    </svg>
  );
}

// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useUIStore } from '@festie/shared/stores/uiStore';
import { AMENITY_ICON_STROKE, amenityGlyph, amenityIconPath } from '@festie/shared/utils';
import type { AmenityType } from '@festie/shared/types';

interface AmenityIconProps {
  type: AmenityType;
  size: number;
  /** Any CSS colour, a token variable included. Without it the icon has the colour of its type. First aid keeps its own. */
  color?: string;
}

/** The shared map icon of an amenity type. Decorative: the text beside it names the type. */
export default function AmenityIcon({ type, size, color }: AmenityIconProps) {
  const theme = useUIStore((s) => s.theme);
  const own = amenityGlyph(type, theme).color;
  // First aid is a white cross on green everywhere. A small one stands on a disc of the same green, so it has no rim.
  if (type === 'medical') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" className="shrink-0 overflow-visible" aria-hidden="true">
        <rect width="24" height="24" rx="7.5" fill={own} stroke="white" strokeOpacity={size < 20 ? 0 : 0.5} />
        <path d={amenityIconPath(type)} fill="white" transform="translate(4 4) scale(0.667)" />
      </svg>
    );
  }
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color ?? own}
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

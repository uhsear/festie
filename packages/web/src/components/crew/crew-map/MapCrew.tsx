// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import type { ComponentProps } from 'react';
import MapDockCard from './MapDockCard';

/** The crew on the map: calls for help, your own share, then everybody who shares. */
export default function MapCrew({ ...props }: Omit<ComponentProps<typeof MapDockCard>, 'arrows' | 'offerAsRow'>) {
  return <MapDockCard {...props} arrows offerAsRow />;
}

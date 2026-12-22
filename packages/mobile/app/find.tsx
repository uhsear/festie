// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import TabsRedirect from '../components/TabsRedirect';

// The Find hub moved into the Map tab; old festie://find links land there.
export default function Find() {
  return <TabsRedirect href="/map" />;
}

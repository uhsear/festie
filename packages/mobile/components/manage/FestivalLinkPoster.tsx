// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
// The library's own matrix builder, so the module count is the one it draws.
// @ts-expect-error the package ships no types for this file
import buildMatrix from 'react-native-qrcode-svg/src/genMatrix';
import { qrPosterLayout } from '@festie/shared/utils/qrPoster';
import ScheduleImagePoster from '../ScheduleImagePoster';

// The screens that show a code re-render often (typing, a closed sheet, a clock tick), so each link is encoded once.
const matrices = new Map<string, unknown[]>();
function genMatrix(value: string, ecl: 'M'): unknown[] {
  let matrix = matrices.get(value);
  if (!matrix) {
    if (matrices.size >= 8) matrices.clear();
    matrices.set(value, (matrix = buildMatrix(value, ecl) as unknown[]));
  }
  return matrix;
}

/** `quietZone` for a 4 module white edge. The library counts it inside `size`, in units of the bare code. */
export const qrQuietZone = (value: string, size: number): number => (4 * size) / (genMatrix(value, 'M')).length;

/**
 * The printed QR poster, captured to a PNG with react-native-view-shot. The native twin of the web
 * FestivalLinkPoster: every position comes from qrPosterLayout.
 */
export default function FestivalLinkPoster({ name, dates, link }: { name: string; dates: string | null; link: string }) {
  const p = qrPosterLayout(name, link, dates);
  const u = p.width / 100;
  return (
    <ScheduleImagePoster model={p}>
      <View style={{ position: 'absolute', left: p.code.x * u, top: p.code.y * u }}>
        <QRCode value={link} size={p.code.size * u} color={p.ink} backgroundColor={p.ground} ecl="M" />
      </View>
    </ScheduleImagePoster>
  );
}

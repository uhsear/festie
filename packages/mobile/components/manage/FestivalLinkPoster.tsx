// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { StyleSheet, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
// The library's own matrix builder, so the module count is the one it draws.
// @ts-expect-error the package ships no types for this file
import buildMatrix from 'react-native-qrcode-svg/src/genMatrix';
import Svg, { Path } from 'react-native-svg';
import { qrPosterLayout } from '@festie/shared/brand';
import { ORGANIZER_COPY as COPY } from '@festie/shared/constants/organizerCopy';
import { colorsDaylight } from '@festie/shared/tokens';
import { posterFont } from '../../hooks/useTokens';
import PosterLockup from '../wrap/PosterLockup';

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
 * FestivalLinkPoster: positions come from qrPosterLayout.
 * Fixed-pixel image: text ignores the OS font size (documented exception to the typeStyle() rule).
 */
export default function FestivalLinkPoster({ name, dates, link }: { name: string; dates: string | null; link: string }) {
  const p = qrPosterLayout(name, link);
  return (
    <View style={{ width: p.width, height: p.height, backgroundColor: p.paper }}>
      {/* Only as tall as the cloth: Android draws an Svg into one bitmap and fails on a full-size one. */}
      <Svg style={s.cloth} width={p.width} height={p.cloth.height}>
        <Path fill={p.cloth.color} d={p.cloth.path} />
      </Svg>
      <View style={[s.title, { top: p.title.top, left: p.left, width: p.title.width, height: p.title.height }]}>
        <Text allowFontScaling={false} numberOfLines={2} style={[s.display, { fontSize: p.title.size, lineHeight: Math.round(p.title.size * 1.1), color: p.cloth.ink }]}>
          {name}
        </Text>
        {dates ? (
          <Text allowFontScaling={false} style={[s.bold, { fontSize: p.title.dateSize, marginTop: 14, color: p.cloth.ink }]}>
            {dates}
          </Text>
        ) : null}
      </View>
      <Text allowFontScaling={false} style={[s.box, s.display, { top: p.heading.top, left: p.left, fontSize: p.heading.size, lineHeight: p.heading.line, color: p.ink }]}>
        {COPY.posterHeading}
      </Text>
      <View style={[s.box, { top: p.code.top, left: p.left }]}>
        <QRCode value={link} size={p.code.size} color={p.ink} backgroundColor={p.paper} ecl="M" />
      </View>
      <View style={[s.footer, { left: p.left, right: p.footer.right, bottom: p.footer.bottom }]}>
        <Text allowFontScaling={false} style={[s.bold, s.address, { fontSize: p.addressSize, color: p.ink }]}>
          {p.address}
        </Text>
        <PosterLockup height={p.footer.nameHeight} palette={colorsDaylight} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  cloth: { position: 'absolute', top: 0, left: 0 },
  box: { position: 'absolute' },
  title: { position: 'absolute', justifyContent: 'center' },
  footer: { position: 'absolute', flexDirection: 'row', alignItems: 'center', gap: 40 },
  address: { flex: 1 },
  display: posterFont(700, true),
  bold: posterFont(700),
});

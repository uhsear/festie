// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useRef, useState } from 'react';
import { PixelRatio, Platform, ScrollView, Share, Text, useWindowDimensions, View, type HostInstance } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import QRCode from 'react-native-qrcode-svg';
import { ORGANIZER_COPY as COPY } from '@festie/shared/constants/organizerCopy';
import { colors } from '@festie/shared/tokens';
import { nativeSharePayload } from '@festie/shared/utils';
import { qrPosterLayout } from '@festie/shared/utils/qrPoster';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import Button from '../Button';
import SheetShell from '../SheetShell';
import FestivalLinkPoster, { qrQuietZone } from './FestivalLinkPoster';

interface FestivalLinkQRSheetProps {
  visible: boolean;
  name: string;
  /** The festival's date range for the poster, or null while no day has a date. */
  dates: string | null;
  link: string;
  onClose: () => void;
}

const nextTwoFrames = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

/** Shows a live festival's public link as a QR code so a crowd can scan it from a poster or a phone. */
export default function FestivalLinkQRSheet({ visible, name, dates, link, onClose }: FestivalLinkQRSheetProps) {
  const t = useTokens();
  const styles = useStyles();
  const { width } = useWindowDimensions();
  const qrSize = Math.min(300, width - 2 * t.spacing[5] - 2 * t.spacing[4]);
  // The quiet zone replaces the card's padding.
  const size = qrSize + 2 * t.spacing[4];
  const posterRef = useRef<HostInstance>(null);
  const [saving, setSaving] = useState(false);
  // The failed festival's link, so the message does not follow the sheet to another festival.
  const [failedLink, setFailedLink] = useState<string | null>(null);
  const share = () => {
    Share.share(nativeSharePayload(COPY.shareText(name), link, Platform.OS === 'ios')).catch(() => undefined);
  };
  const savePoster = async () => {
    setSaving(true);
    setFailedLink(null);
    try {
      // The poster mounts only while saving: wait for it to be laid out.
      await nextTwoFrames();
      const { width: w, height: h } = qrPosterLayout(name, link);
      // iOS view-shot takes points and renders at the device scale; Android takes pixels.
      const toUnits = Platform.OS === 'ios' ? 1 / PixelRatio.get() : 1;
      const uri = await captureRef(posterRef, { format: 'png', quality: 1, width: w * toUnits, height: h * toUnits, result: 'tmpfile' });
      if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available');
      await Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: COPY.posterSave });
    } catch (err) {
      console.warn('festival poster: capture failed', err);
      setFailedLink(link);
    } finally {
      setSaving(false);
    }
  };
  return (
    <SheetShell visible={visible} onClose={onClose} backdropLabel={COPY.qrBackdrop}>
      <ScrollView bounces={false} style={styles.scroll} contentContainerStyle={styles.sheet}>
        <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {COPY.qrTitle(name)}
        </Text>
        <View style={styles.qrCard}>
          {/* Dark on white so cameras lock fast in low festival light. */}
          {link ? <QRCode value={link} size={size} quietZone={qrQuietZone(link, size)} color={colors.bg.primary} backgroundColor={colors.text.onAccent} ecl="M" /> : null}
        </View>
        <Text style={styles.caption} maxFontSizeMultiplier={MAX_FONT_SCALE} selectable>
          {link}
        </Text>
        <Button label={COPY.qrShare} onPress={share} style={styles.full} />
        <Button label={COPY.posterSave} loading={saving} loadingLabel={COPY.posterSaving} variant="secondary" onPress={() => void savePoster()} style={styles.full} />
        {failedLink === link ? (
          <Text style={styles.caption} maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityRole="alert" accessibilityLiveRegion="polite">
            {COPY.posterFailed}
          </Text>
        ) : null}
      </ScrollView>
      {saving ? (
        <View style={styles.offscreen} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <View ref={posterRef} collapsable={false}>
            <FestivalLinkPoster name={name} dates={dates} link={link} />
          </View>
        </View>
      ) : null}
    </SheetShell>
  );
}

const useStyles = makeStyles((t) => ({
  scroll: { flexGrow: 0 },
  sheet: { alignItems: 'center', gap: t.spacing[3] },
  title: { ...typeStyle('title'), color: t.colors.text.primary, alignSelf: 'stretch' },
  qrCard: { borderRadius: t.radii.default, overflow: 'hidden' },
  caption: { ...typeStyle('caption'), color: t.colors.text.secondary, textAlign: 'center' },
  full: { alignSelf: 'stretch' },
  offscreen: { position: 'absolute', left: -99999, top: 0 },
}));

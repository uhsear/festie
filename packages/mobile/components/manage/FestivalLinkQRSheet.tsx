// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { Platform, ScrollView, Share, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { ORGANIZER_COPY as COPY } from '@festie/shared/constants/organizerCopy';
import { colors } from '@festie/shared/tokens';
import { nativeSharePayload } from '@festie/shared/utils';
import { makeStyles, typeStyle, MAX_FONT_SCALE } from '../../hooks/useTokens';
import Button from '../Button';
import SheetShell from '../SheetShell';

interface FestivalLinkQRSheetProps {
  visible: boolean;
  name: string;
  link: string;
  onClose: () => void;
}

/** Shows a live festival's public link as a QR code so a crowd can scan it from a poster or a phone. */
export default function FestivalLinkQRSheet({ visible, name, link, onClose }: FestivalLinkQRSheetProps) {
  const styles = useStyles();
  const share = () => {
    Share.share(nativeSharePayload(COPY.shareText(name), link, Platform.OS === 'ios')).catch(() => undefined);
  };
  return (
    <SheetShell visible={visible} onClose={onClose} backdropLabel={COPY.qrBackdrop}>
      <ScrollView bounces={false} style={styles.scroll} contentContainerStyle={styles.sheet}>
        <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {name}
        </Text>
        <View style={styles.qrCard}>
          {/* Dark on white so cameras lock fast in low festival light. */}
          <QRCode value={link} size={220} color={colors.bg.primary} backgroundColor={colors.text.onAccent} ecl="M" />
        </View>
        <Text style={styles.caption} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {COPY.qrCaption}
        </Text>
        <Text style={styles.caption} maxFontSizeMultiplier={MAX_FONT_SCALE} selectable>
          {link}
        </Text>
        <Button label={COPY.qrShare} onPress={share} style={styles.full} />
        <Button label={COPY.qrClose} variant="secondary" onPress={onClose} style={styles.full} />
      </ScrollView>
    </SheetShell>
  );
}

const useStyles = makeStyles((t) => ({
  scroll: { flexGrow: 0 },
  sheet: { alignItems: 'center', gap: t.spacing[3] },
  title: { ...typeStyle('title'), color: t.colors.text.primary, textAlign: 'center' },
  qrCard: { backgroundColor: colors.text.onAccent, padding: t.spacing[4], borderRadius: t.radii.default },
  caption: { ...typeStyle('caption'), color: t.colors.text.secondary, textAlign: 'center' },
  full: { alignSelf: 'stretch' },
}));

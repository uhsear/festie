// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { Platform, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { buildJoinUrl } from '@festie/shared/utils';
import { colors } from '@festie/shared/tokens';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import SheetShell from './SheetShell';
import { qrQuietZone } from './manage/FestivalLinkPoster';

interface InviteQRSheetProps {
  visible: boolean;
  crewName: string;
  code: string;
  onClose: () => void;
}

/** Shows the invite link as a QR code so friends standing together can join by scanning. */
export default function InviteQRSheet({ visible, crewName, code, onClose }: InviteQRSheetProps) {
  const t = useTokens();
  const styles = useStyles();
  const { width } = useWindowDimensions();
  const qrSize = Math.min(300, width - 2 * t.spacing[5] - 2 * t.spacing[4]);
  // Fills the aqua card: the quiet zone is part of the code's own box.
  const size = qrSize + t.spacing[4];
  const url = buildJoinUrl(code);
  return (
    <SheetShell visible={visible} onClose={onClose} backdropLabel="Close QR code">
      {/* The sheet caps at 90% of the screen; the body scrolls at large text. */}
      <ScrollView bounces={false} style={styles.scroll} contentContainerStyle={styles.sheet}>
      <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
        Scan to join {crewName}
      </Text>
      <View style={styles.card}>
        <View style={styles.qrCard}>
          {/* Dark on white so cameras lock fast in low festival light. */}
          <QRCode value={url} size={size} quietZone={qrQuietZone(url, size)} color={colors.bg.primary} backgroundColor="#FFFFFF" ecl="M" />
        </View>
        <Text
          style={styles.code}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          accessibilityLabel={`Invite code ${code}`}
        >
          {code}
        </Text>
      </View>
      </ScrollView>
    </SheetShell>
  );
}

const useStyles = makeStyles((t) => ({
  scroll: {
    flexGrow: 0,
  },
  sheet: {
    alignItems: 'center',
    gap: t.spacing[3],
  },
  title: {
    ...typeStyle('title'),
    color: t.colors.text.primary,
    alignSelf: 'stretch',
  },
  // Stage aqua and dark ink in both themes: the Daylight aqua is a dark green.
  card: {
    alignItems: 'center',
    gap: t.spacing[2],
    padding: t.spacing[2],
    borderRadius: t.radii.default,
    backgroundColor: colors.accent.aqua,
  },
  qrCard: {
    borderRadius: t.radii.default,
    overflow: 'hidden',
  },
  code: {
    ...typeStyle('heading'),
    color: colors.bg.primary,
    fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }),
    letterSpacing: 4,
  },
}));

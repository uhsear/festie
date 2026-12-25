// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { ScrollView, Text, useWindowDimensions, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { buildJoinUrl } from '@festie/shared/utils';
import { colors } from '@festie/shared/tokens';
import { makeStyles, posterFont, typeScaleCap, typeStyle, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import DisplayWords from './DisplayWords';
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
  // Fills the white tile: the quiet zone is part of the code's own box.
  const size = qrSize + 2 * t.spacing[4];
  const url = buildJoinUrl(code);
  return (
    <SheetShell
      visible={visible}
      onClose={onClose}
      backdropLabel="Close"
      title={
        <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={typeScaleCap('display-sm')}>
          <DisplayWords text={`Scan to join ${crewName}`} fontSize={styles.title.fontSize} />
        </Text>
      }
    >
      {/* The sheet caps at 90% of the screen; the body scrolls at large text. */}
      <ScrollView bounces={false} style={styles.scroll} contentContainerStyle={styles.sheet}>
        <View style={styles.tile}>
          {/* Dark on white so cameras lock fast in low festival light. */}
          <QRCode value={url} size={size} quietZone={qrQuietZone(url, size)} color={colors.bg.primary} backgroundColor="#FFFFFF" ecl="M" />
        </View>
        <Text style={styles.code} maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityLabel={`Invite code ${[...code].join(' ')}`}>
          {code.slice(0, 2)}
          {/* The gap after the third sign is spacing, not a space in the code. */}
          <Text style={styles.gap}>{code.slice(2, 3)}</Text>
          {code.slice(3)}
        </Text>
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
    gap: t.spacing[4],
  },
  title: {
    ...typeStyle('display-sm'),
    color: t.colors.text.primary,
  },
  tile: {
    maxWidth: '100%',
    borderRadius: t.radii.default,
    overflow: 'hidden',
  },
  code: {
    ...typeStyle('heading'),
    ...posterFont(600),
    color: t.colors.text.primary,
    letterSpacing: 2,
  },
  gap: {
    letterSpacing: t.spacing[3],
  },
}));

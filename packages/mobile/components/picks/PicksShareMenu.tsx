import { useState } from 'react';
import { ActionSheetIOS, ActivityIndicator, Platform, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { COPY } from '@festie/shared/constants';
import AppPressable from '../AppPressable';
import SheetShell from '../SheetShell';
import { useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { useStyles } from './styles';

interface PicksShareMenuProps {
  exportBusy: boolean;
  handleAddToCalendar: () => void;
  handleSharePicks: () => void;
  signedIn: boolean;
}

/** The share icon in the Picks title bar: the system action sheet on iOS, SheetShell on Android. */
export default function PicksShareMenu({ exportBusy, handleAddToCalendar, handleSharePicks, signedIn }: PicksShareMenuProps) {
  const styles = useStyles();
  const t = useTokens();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  // Only the link needs an account; a guest can still save an image and export to a calendar.
  const options = [
    { label: signedIn ? 'Share link or QR' : 'Sign in to share a link or QR', run: handleSharePicks },
    { label: COPY.picks.saveImage, run: () => router.push('/picks-image') },
    { label: 'Add to calendar', run: handleAddToCalendar },
  ];

  const show = () => {
    if (Platform.OS !== 'ios') {
      setOpen(true);
      return;
    }
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title: COPY.picks.share,
        options: [...options.map((o) => o.label), 'Close'],
        cancelButtonIndex: options.length,
      },
      (index) => options[index]?.run(),
    );
  };

  return (
    <>
      <AppPressable
        style={styles.headerIcon}
        onPress={show}
        disabled={exportBusy}
        accessibilityRole="button"
        accessibilityLabel={COPY.picks.share}
        accessibilityState={{ disabled: exportBusy, busy: exportBusy }}
      >
        {exportBusy ? (
          <ActivityIndicator size="small" color={t.colors.accent.aqua} />
        ) : (
          <Ionicons name="share-outline" size={t.iconSize.md} color={t.colors.accent.aqua} />
        )}
      </AppPressable>
      {Platform.OS !== 'ios' ? (
        <SheetShell visible={open} onClose={() => setOpen(false)} backdropLabel="Close">
          <Text style={styles.menuTitle} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {COPY.picks.share}
          </Text>
          {options.map((o) => (
            <AppPressable
              key={o.label}
              style={styles.menuOption}
              onPress={() => {
                setOpen(false);
                o.run();
              }}
              accessibilityRole="button"
              accessibilityLabel={o.label}
            >
              <Text style={styles.menuOptionText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {o.label}
              </Text>
            </AppPressable>
          ))}
        </SheetShell>
      ) : null}
    </>
  );
}

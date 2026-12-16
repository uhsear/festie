import { useState } from 'react';
import { ActionSheetIOS, Platform, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ANNOUNCED_NAMES_COPY as COPY } from '@festie/shared/constants/announcedNamesCopy';
import AppPressable from '../../AppPressable';
import SheetShell from '../../SheetShell';
import { makeStyles, typeStyle, useTokens } from '../../../hooks/useTokens';
import type { RowAction, RowActionKey } from '../../../app/admin/festivalEditState';

interface Props {
  name: string;
  actions: RowAction[];
  onSelect: (key: RowActionKey) => void;
  disabled?: boolean;
}

/**
 * The "..." button of one announced act. iOS opens the system action sheet (react-native core);
 * Android opens the app's SheetShell list. The parent confirms every destructive pick.
 */
export default function AnnouncedNameRowActions({ name, actions, onSelect, disabled = false }: Props) {
  const t = useTokens();
  const styles = useStyles();
  const [open, setOpen] = useState(false);

  const show = () => {
    if (Platform.OS !== 'ios') {
      setOpen(true);
      return;
    }
    const cancelButtonIndex = actions.length;
    const destructiveButtonIndex = actions.findIndex((a) => a.destructive);
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title: name,
        options: [...actions.map((a) => a.label), COPY.actions.close],
        cancelButtonIndex,
        ...(destructiveButtonIndex >= 0 ? { destructiveButtonIndex } : {}),
      },
      (index) => {
        const picked = actions[index];
        if (picked) onSelect(picked.key);
      },
    );
  };

  return (
    <>
      <AppPressable
        style={styles.more}
        onPress={show}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={COPY.moreActions(name)}
        accessibilityState={{ disabled, expanded: open }}
      >
        <Ionicons name="ellipsis-horizontal" size={t.iconSize.md} color={t.colors.text.secondary} />
      </AppPressable>
      {Platform.OS !== 'ios' ? (
        <SheetShell visible={open} onClose={() => setOpen(false)} backdropLabel={COPY.actions.close}>
          <Text style={styles.title} accessibilityRole="header">
            {name}
          </Text>
          <ScrollView keyboardShouldPersistTaps="handled">
            <View>
              {actions.map((a) => (
                <AppPressable
                  key={a.key}
                  style={styles.option}
                  onPress={() => {
                    setOpen(false);
                    onSelect(a.key);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={a.label}
                >
                  <Text style={[styles.optionLabel, a.destructive && styles.optionDanger]}>{a.label}</Text>
                </AppPressable>
              ))}
            </View>
          </ScrollView>
        </SheetShell>
      ) : null}
    </>
  );
}

const useStyles = makeStyles((t) => ({
  more: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { ...typeStyle('title'), color: t.colors.text.primary },
  option: { minHeight: 48, justifyContent: 'center', paddingVertical: t.spacing[2] },
  optionLabel: { ...typeStyle('body'), color: t.colors.text.primary },
  optionDanger: { color: t.colors.text.danger },
}));

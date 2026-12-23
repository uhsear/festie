import { useState } from 'react';
import { ActionSheetIOS, Platform, ScrollView, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AppPressable from './AppPressable';
import SheetShell from './SheetShell';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';

interface RowAction {
  key: string;
  label: string;
  destructive?: boolean;
}

interface RowActionsProps {
  /** What the row is about: the spoken name of the button and the title of the menu. */
  name: string;
  actions: RowAction[];
  onSelect: (key: string) => void;
  disabled?: boolean;
}

/**
 * The "..." button of a list row. iOS opens the system action sheet, Android a SheetShell list.
 * The parent confirms every destructive pick.
 */
export default function RowActions({ name, actions, onSelect, disabled = false }: RowActionsProps) {
  const t = useTokens();
  const styles = useStyles();
  const [open, setOpen] = useState(false);

  const show = () => {
    if (Platform.OS !== 'ios') {
      setOpen(true);
      return;
    }
    const destructiveButtonIndex = actions.findIndex((a) => a.destructive);
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title: name,
        options: [...actions.map((a) => a.label), 'Close'],
        cancelButtonIndex: actions.length,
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
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`More actions for ${name}`}
        accessibilityState={{ disabled, expanded: open }}
      >
        <Ionicons name="ellipsis-horizontal" size={t.iconSize.md} color={t.colors.text.secondary} />
      </AppPressable>
      {Platform.OS !== 'ios' ? (
        <SheetShell visible={open} onClose={() => setOpen(false)} backdropLabel="Close">
          <Text style={styles.title} accessibilityRole="header">
            {name}
          </Text>
          <ScrollView keyboardShouldPersistTaps="handled">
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
          </ScrollView>
        </SheetShell>
      ) : null}
    </>
  );
}

const useStyles = makeStyles((t) => ({
  more: {
    minWidth: t.minTarget,
    minHeight: t.minTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { ...typeStyle('title'), color: t.colors.text.primary },
  option: { minHeight: 48, justifyContent: 'center', paddingVertical: t.spacing[2] },
  optionLabel: { ...typeStyle('body'), color: t.colors.text.primary },
  optionDanger: { color: t.colors.text.danger },
}));

import { useState } from 'react';
import { View, Text } from 'react-native';
import AppPressable from './AppPressable';
import LiveText from './LiveText';
import { Ionicons } from '@expo/vector-icons';
import { ACCOUNT_COPY } from '@festie/shared/constants';
import { mapErrorToUserMessage } from '@festie/shared/services';
import { useAuthStore, useUIStore } from '@festie/shared/stores';
import { displayNameError } from '@festie/shared/utils';
import Button from './Button';
import TextField from './TextField';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useFormShown } from '../hooks/useFormShown';
import { useHaptics } from '../hooks/useHaptics';

/**
 * Display-name editor for the Account screen.
 *
 * Wired to the shared authStore.updateDisplayName → PUT /account/display-name
 * with { displayName }. The display name is the friendly name shown across
 * crews/account; it falls back to the @username when unset. The username
 * itself is the permanent handle and is NOT editable here — it's shown
 * read-only beneath the form.
 */
const MAX_LEN = 50;
const DISPLAY_NAME_LABEL = 'New display name';

interface AccountDisplayNameSectionProps {
  /** Hairline above the row, for stacked rows in one card. */
  divider?: boolean;
  /** Called once each time the form opens, so the page can scroll it into view. */
  onFormShown?: () => void;
}

export default function AccountDisplayNameSection({ divider, onFormShown }: AccountDisplayNameSectionProps) {
  const t = useTokens();
  const styles = useStyles();
  const haptics = useHaptics();
  const user = useAuthStore((s) => s.user);
  const updateDisplayName = useAuthStore((s) => s.updateDisplayName);
  const offlineMode = useUIStore((s) => s.offlineMode);

  const username = user?.username ?? '';
  const currentName = user?.name ?? '';

  const [open, setOpen] = useState(false);
  const onFormLayout = useFormShown(open, onFormShown);
  // Only the user's edit is state, so a refreshed name shows through an untouched field.
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? currentName;
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Transient inline confirmation — a quiet "Saved" beats a modal Alert for a
  // non-destructive success the user can already see worked (matches the
  // password/avatar sections; Alerts are reserved for destructive confirmations).
  const [saved, setSaved] = useState(false);
  // iOS lacks Android's input ripple, so give the field an explicit focus
  // affordance: accent border + subtle aqua ring (paired per token note).

  const reset = () => {
    setDraft(null);
    setError(null);
    setSaved(false);
  };

  const toggle = () => {
    setOpen((prev) => {
      if (prev) reset();
      return !prev;
    });
  };

  const trimmed = value.trim();
  const saveDisabled = offlineMode || !trimmed || trimmed === currentName;

  const validate = (): string | null => {
    if (trimmed.length > MAX_LEN) return ACCOUNT_COPY.displayNameTooLong;
    const markup = displayNameError(trimmed);
    if (markup) return markup;
    return null;
  };

  const submit = async () => {
    const validationError = validate();
    if (validationError) {
      setError(validationError);
      haptics.warning();
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await updateDisplayName(trimmed);
      setDraft(null);
      haptics.success();
      // Stay open: collapsing on a timer would pull the form out from under screen reader focus.
      setSaved(true);
    } catch (err) {
      haptics.warning();
      setError(mapErrorToUserMessage(err, ACCOUNT_COPY.displayNameFailed));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={divider && styles.divider}>
      <AppPressable
        style={styles.row}
        onPress={toggle}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <View style={styles.rowIcon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Ionicons name="person-outline" size={t.iconSize.md} color={t.colors.text.secondary} />
        </View>
        <View style={styles.rowBody}>
          <Text style={styles.rowTitle}>{ACCOUNT_COPY.displayNameLabel}</Text>
          <Text style={styles.rowHint}>
            {currentName || (username ? `@${username}` : 'Set a display name')}
          </Text>
        </View>
        <Ionicons name={open ? 'chevron-up' : 'chevron-forward'} size={t.iconSize.action} color={t.colors.text.placeholder} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
      </AppPressable>

      {open ? (
        <View style={styles.form} onLayout={onFormLayout}>
          <View>
            <TextField
              label={DISPLAY_NAME_LABEL}
              rowStyle={styles.fieldRow}
              value={value}
              onChangeText={(v) => {
                setDraft(v);
                setError(null);
                setSaved(false);
              }}
              placeholder={ACCOUNT_COPY.displayNamePlaceholder}
              autoCapitalize="words"
              autoCorrect={false}
              maxLength={MAX_LEN}
              editable={!submitting}
              returnKeyType="done"
              onSubmitEditing={() => !saveDisabled && void submit()}
              trailing={
                value.length > 0 && !submitting ? (
                  <AppPressable
                    onPress={() => setDraft('')}
                    borderless
                    accessibilityRole="button"
                    accessibilityLabel="Clear display name"
                    style={styles.clear}
                  >
                    <Ionicons name="close-circle" size={t.iconSize.action} color={t.colors.text.placeholder} />
                  </AppPressable>
                ) : null
              }
            />
          </View>

          <View style={styles.metaRow}>
            {username ? (
              <Text style={styles.handleHint} numberOfLines={1}>
                @{username} · username can’t be changed
              </Text>
            ) : (
              <View />
            )}
            <Text
              style={[styles.counter, trimmed.length > MAX_LEN && styles.counterOver]}
              maxFontSizeMultiplier={MAX_FONT_SCALE}
            >
              {value.length}/{MAX_LEN}
            </Text>
          </View>

          {error ? <LiveText style={styles.error}>{error}</LiveText> : null}

          {saved ? (
            <View style={styles.savedRow}>
              <Ionicons name="checkmark-circle" size={t.iconSize.compact} color={t.colors.status.verified} style={styles.savedIcon} accessible={false} importantForAccessibility="no" />
              <LiveText kind="status" style={styles.savedText}>{ACCOUNT_COPY.displayNameSaved}</LiveText>
            </View>
          ) : null}

          <Button
            label={ACCOUNT_COPY.saveDisplayName}
            onPress={() => void submit()}
            loading={submitting}
            disabled={saveDisabled}
            accessibilityHint={offlineMode ? ACCOUNT_COPY.offlineHint : undefined}
          />
          {offlineMode ? <Text style={styles.rowHint}>{ACCOUNT_COPY.offlineHint}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  divider: {
    borderTopWidth: 1,
    borderTopColor: t.colors.border.default,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    minHeight: 56,
  },
  rowIcon: {
    width: 24,
    alignItems: 'center',
  },
  rowBody: {
    flex: 1,
    gap: t.spacing[1],
  },
  rowTitle: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  rowHint: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  form: {
    paddingHorizontal: t.spacing[4],
    paddingBottom: t.spacing[4],
    gap: t.spacing[3],
    borderTopWidth: 1,
    borderTopColor: t.colors.border.default,
    paddingTop: t.spacing[3],
  },
  // The form's own gap spaces the field, so drop TextField's bottom margin.
  fieldRow: {
    marginBottom: 0,
    minHeight: 48,
  },
  clear: {
    minWidth: t.minTarget,
    minHeight: t.minTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.spacing[2],
    marginTop: -t.spacing[1],
  },
  handleHint: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
    flexShrink: 1,
  },
  counter: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  counterOver: {
    color: t.colors.text.danger,
  },
  error: {
    ...typeStyle('caption'),
    color: t.colors.text.danger,
  },
  savedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: -t.spacing[1],
  },
  savedIcon: {
    marginRight: 4,
  },
  savedText: {
    ...typeStyle('caption'),
    color: t.colors.status.verified,
  },
}));

import { useState } from 'react';
import { View, Text, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuthStore, useUIStore } from '@festie/shared/stores';
import { mapErrorToUserMessage } from '@festie/shared/services';
import { ACCOUNT_COPY, PAYMENT_COPY, PAYMENT_FIELDS } from '@festie/shared/constants';
import { paymentProfileUrl } from '@festie/shared/utils';
import AppPressable from './AppPressable';
import Button from './Button';
import LiveText from './LiveText';
import TextField from './TextField';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { useFormShown } from '../hooks/useFormShown';
import { useHaptics } from '../hooks/useHaptics';

type Handles = Record<'venmo' | 'cashapp' | 'paypal', string>;

/** A field follows the stored handle until the user edits it; '' is a real edit. */
export function draftHandles(saved: Handles, drafts: Partial<Handles>) {
  const values: Handles = { ...saved, ...drafts };
  const dirty =
    values.venmo.trim() !== saved.venmo || values.cashapp.trim() !== saved.cashapp || values.paypal.trim() !== saved.paypal;
  return { values, dirty };
}

interface AccountPaymentHandlesSectionProps {
  /** Hairline above the row, for stacked rows in one card. */
  divider?: boolean;
  /** Called once each time the form opens, so the page can scroll it into view. */
  onFormShown?: () => void;
}

/**
 * Payment-handle editor for the Account screen. Sets Venmo / Cash App / PayPal
 * handles used to build prefilled settle-up deep links in the crew expenses
 * tab. All optional; clearing a field removes it. A leading @/$ is normalized
 * server-side. PUT /account/payment-handles → { user } (serializePublicUser).
 */
export default function AccountPaymentHandlesSection({ divider, onFormShown }: AccountPaymentHandlesSectionProps) {
  const t = useTokens();
  const styles = useStyles();
  const haptics = useHaptics();
  const user = useAuthStore((s) => s.user);
  const updatePaymentHandles = useAuthStore((s) => s.updatePaymentHandles);
  const offlineMode = useUIStore((s) => s.offlineMode);

  const current = {
    venmo: user?.venmoHandle ?? '',
    cashapp: user?.cashappCashtag ?? '',
    paypal: user?.paypalHandle ?? '',
  };

  const [open, setOpen] = useState(false);
  const onFormLayout = useFormShown(open, onFormShown);
  const [drafts, setDrafts] = useState<Partial<Handles>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Transient inline confirmation — a quiet "Saved" beats a modal Alert for a
  // non-destructive success (matches the password/avatar sections; Alerts are
  // reserved for destructive confirmations).
  const [saved, setSaved] = useState(false);

  const { values, dirty } = draftHandles(current, drafts);
  const edit = (method: keyof Handles, value: string) => {
    setDrafts((d) => ({ ...d, [method]: value }));
    setSaved(false);
  };

  const openTest = async (method: 'venmo' | 'cashapp' | 'paypal', value: string) => {
    const url = paymentProfileUrl(method, value);
    if (!url) return;
    try {
      await Linking.openURL(url);
    } catch {
      setError(ACCOUNT_COPY.openLinkFailed);
    }
  };

  const count = [current.venmo, current.cashapp, current.paypal].filter(Boolean).length;
  const summary =
    [current.venmo && 'Venmo', current.cashapp && 'Cash App', current.paypal && 'PayPal'].filter(Boolean).join(' · ') ||
    'Add a way to get paid back';

  const reset = () => {
    setDrafts({});
    setError(null);
    setSaved(false);
  };

  const toggle = () => {
    setOpen((prev) => {
      if (prev) reset();
      return !prev;
    });
  };

  const submit = async () => {
    setSubmitting(true);
    setError(null);
    setSaved(false);
    try {
      await updatePaymentHandles({
        venmoHandle: values.venmo,
        cashappCashtag: values.cashapp,
        paypalHandle: values.paypal,
      });
      setDrafts({});
      haptics.success();
      setSaved(true);
    } catch (err) {
      haptics.warning();
      setError(mapErrorToUserMessage(err, PAYMENT_COPY.saveFailed));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={divider && styles.divider}>
      <AppPressable
        style={styles.row}
        onPress={toggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <View style={styles.rowIcon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Ionicons name="wallet-outline" size={t.iconSize.md} color={t.colors.text.secondary} />
        </View>
        <View style={styles.rowBody}>
          <Text style={styles.rowTitle}>{PAYMENT_COPY.title}</Text>
          <Text style={styles.rowHint}>
            {summary}
          </Text>
        </View>
        {count > 0 && !open ? (
          <View style={styles.countPill}>
            <Text style={styles.countText}>{count}</Text>
          </View>
        ) : null}
        <Ionicons name={open ? 'chevron-up' : 'chevron-forward'} size={t.iconSize.action} color={t.colors.text.placeholder} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
      </AppPressable>

      {open ? (
        <View style={styles.form} onLayout={onFormLayout}>
          <Text style={styles.formIntro}>{PAYMENT_COPY.intro}</Text>

          {PAYMENT_FIELDS.map((field) => (
            <PrefixField
              key={field.key}
              label={field.label}
              prefix={field.prefix}
              value={values[field.method]}
              onChangeText={(v) => edit(field.method, v)}
              placeholder={field.placeholder}
              editable={!submitting}
              onTest={() => void openTest(field.method, values[field.method])}
            />
          ))}

          {error ? (
            <LiveText style={styles.error}>{error}</LiveText>
          ) : null}

          {saved ? (
            <View style={styles.savedRow}>
              <Ionicons name="checkmark-circle" size={t.iconSize.compact} color={t.colors.status.verified} style={styles.savedIcon} accessible={false} importantForAccessibility="no" />
              <LiveText kind="status" style={styles.savedText}>Saved</LiveText>
            </View>
          ) : null}

          <Button
            label={ACCOUNT_COPY.save}
            onPress={() => void submit()}
            loading={submitting}
            disabled={!dirty || offlineMode}
            accessibilityHint={offlineMode ? ACCOUNT_COPY.offlineHint : undefined}
            style={styles.submit}
          />
          {offlineMode ? <Text style={styles.offlineNote}>{ACCOUNT_COPY.offlineHint}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

/** A labelled text field with a fixed leading affordance (@, $, paypal.me/). */
function PrefixField({
  label,
  prefix,
  value,
  onChangeText,
  placeholder,
  editable,
  onTest,
}: {
  label: string;
  prefix: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder: string;
  editable: boolean;
  onTest: () => void;
}) {
  const t = useTokens();
  const styles = useStyles();
  return (
    <View>
      <TextField
        label={label}
        rowStyle={styles.fieldRow}
        leading={<Text style={styles.prefix}>{prefix}</Text>}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={64}
        editable={editable}
        trailing={
          value.length > 0 && editable ? (
            <AppPressable
              onPress={() => onChangeText('')}
              borderless
              accessibilityRole="button"
              accessibilityLabel={`Clear ${label}`}
              style={styles.clear}
            >
              <Ionicons name="close-circle" size={t.iconSize.sm} color={t.colors.text.placeholder} />
            </AppPressable>
          ) : null
        }
      />
      {value.trim().length > 0 ? (
        <AppPressable
          onPress={onTest}
          accessibilityRole="link"
          accessibilityLabel={PAYMENT_COPY.testLabel(label)}
          style={styles.testLink}
        >
          <Text style={styles.testText}>{PAYMENT_COPY.test}</Text>
        </AppPressable>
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
  countPill: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: t.spacing[2],
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.aquaAlpha[12],
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: {
    ...typeStyle('caption'),
    color: t.colors.accent.aqua,
  },
  form: {
    paddingHorizontal: t.spacing[4],
    paddingBottom: t.spacing[4],
    gap: t.spacing[3],
    borderTopWidth: 1,
    borderTopColor: t.colors.border.default,
    paddingTop: t.spacing[3],
  },
  formIntro: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  // The form's own gap spaces the fields, so drop TextField's bottom margin.
  fieldRow: {
    marginBottom: 0,
    minHeight: 48,
  },
  prefix: {
    ...typeStyle('body'),
    color: t.colors.text.muted,
  },
  offlineNote: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  testLink: {
    alignSelf: 'flex-start',
    minWidth: t.minTarget,
    minHeight: t.minTarget,
    justifyContent: 'center',
  },
  testText: {
    ...typeStyle('caption'),
    color: t.colors.accent.aqua,
  },
  clear: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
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
  // Submit CTA layout only — fill/ink/disabled live in components/Button (F8).
  submit: {
    marginTop: t.spacing[1],
  },
}));

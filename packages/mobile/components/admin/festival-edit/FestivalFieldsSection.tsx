import { Alert, Linking, Text, View, type HostInstance } from 'react-native';
import { MANAGE_EDIT_COPY } from '@festie/shared/constants/manageEditCopy';
import AppPressable from '../../AppPressable';
import SectionLabel from '../../SectionLabel';
import { LabeledTextInput, ModalSelect, type SelectOption } from '..';
import { type FormState } from '../../../app/admin/festivalEditState';
import { useStyles } from './styles';

interface FestivalFieldsSectionProps {
  /** Ref callback factory: registers a field so an error can scroll to and focus it. */
  blockRef: (key: string) => (el: HostInstance | null) => void;
  fieldIssues: (key: string, fields: string[]) => string | null;
  form: FormState;
  /** Name and location of a live festival of an unverified organization: only Festie changes them. */
  identityLocked?: boolean;
  /** Viewer: every input is locked. */
  readOnly?: boolean;
  /** Required-field messages, shown under the field after a failed save. */
  requiredErrors: { name: string | null; location: string | null; timeZone: string | null };
  timeZoneOptions: SelectOption[];
  updateForm: (updater: (f: FormState) => FormState) => void;
}

export default function FestivalFieldsSection({
  blockRef,
  fieldIssues,
  form,
  identityLocked = false,
  readOnly = false,
  requiredErrors,
  timeZoneOptions,
  updateForm,
}: FestivalFieldsSectionProps) {
  const styles = useStyles();
  return (
    <>
      <SectionLabel>Festival</SectionLabel>
      <View style={styles.card}>
        <LabeledTextInput
          fieldRef={blockRef('festival:name')}
          label="Name"
          value={form.name}
          onChangeText={(v) => updateForm((f) => ({ ...f, name: v }))}
          placeholder="Festival name"
          autoCapitalize="words"
          editable={!readOnly && !identityLocked}
          error={fieldIssues('festival:name', ['name']) ?? requiredErrors.name}
        />
        <LabeledTextInput
          fieldRef={blockRef('festival:location')}
          label="Location"
          value={form.location}
          onChangeText={(v) => updateForm((f) => ({ ...f, location: v }))}
          placeholder="City, venue"
          autoCapitalize="words"
          editable={!readOnly && !identityLocked}
          error={requiredErrors.location}
        />
        {identityLocked ? (
          <>
            <Text style={styles.emptyHint}>{MANAGE_EDIT_COPY.identityLockedHint}</Text>
            <AppPressable
              onPress={() => {
                Linking.openURL('mailto:support@festie.us').catch(() =>
                  Alert.alert(MANAGE_EDIT_COPY.contactFestie, MANAGE_EDIT_COPY.contactFestieNoMail),
                );
              }}
              style={styles.locationBtn}
              activeOpacity={0.7}
              accessibilityRole="link"
              accessibilityLabel={`${MANAGE_EDIT_COPY.contactFestie}, email support@festie.us`}
            >
              <Text style={styles.locationBtnText}>{MANAGE_EDIT_COPY.contactFestie}</Text>
            </AppPressable>
          </>
        ) : null}
        <ModalSelect
          fieldRef={blockRef('festival:timeZone')}
          label="Time zone"
          value={form.timeZone}
          options={timeZoneOptions}
          onSelect={(v) => updateForm((f) => ({ ...f, timeZone: v }))}
          placeholder="Choose a time zone"
          searchable
          disabled={readOnly}
          hint="Set times, countdowns and reminders use this zone."
        />
        {requiredErrors.timeZone ? (
          <Text style={styles.fieldError} accessibilityLiveRegion="polite">
            {requiredErrors.timeZone}
          </Text>
        ) : null}
        <LabeledTextInput
          label="B2B separator"
          value={form.b2bSeparator}
          onChangeText={(v) => updateForm((f) => ({ ...f, b2bSeparator: v }))}
          placeholder="b2b"
          autoCapitalize="none"
          maxLength={10}
          editable={!readOnly}
          hint="Joins B2B artist names, for example b2b, vs or &. Up to 10 characters."
        />
      </View>
    </>
  );
}

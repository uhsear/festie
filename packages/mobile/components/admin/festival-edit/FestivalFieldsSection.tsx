import { Text, View, type HostInstance } from 'react-native';
import SectionLabel from '../../SectionLabel';
import { LabeledTextInput, ModalSelect, type SelectOption } from '..';
import { type FormState } from '../../../app/admin/festivalEditState';
import { useStyles } from './styles';

interface FestivalFieldsSectionProps {
  /** Ref callback factory: registers a field so an error can scroll to and focus it. */
  blockRef: (key: string) => (el: HostInstance | null) => void;
  fieldIssues: (key: string, fields: string[]) => string | null;
  form: FormState;
  /** Required-field messages, shown under the field after a failed save. */
  requiredErrors: { name: string | null; location: string | null; timeZone: string | null };
  timeZoneOptions: SelectOption[];
  updateForm: (updater: (f: FormState) => FormState) => void;
}

export default function FestivalFieldsSection({
  blockRef,
  fieldIssues,
  form,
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
          error={fieldIssues('festival:name', ['name']) ?? requiredErrors.name}
        />
        <LabeledTextInput
          fieldRef={blockRef('festival:location')}
          label="Location"
          value={form.location}
          onChangeText={(v) => updateForm((f) => ({ ...f, location: v }))}
          placeholder="City, venue"
          autoCapitalize="words"
          error={requiredErrors.location}
        />
        <ModalSelect
          fieldRef={blockRef('festival:timeZone')}
          label="Time zone"
          value={form.timeZone}
          options={timeZoneOptions}
          onSelect={(v) => updateForm((f) => ({ ...f, timeZone: v }))}
          placeholder="Choose a time zone"
          searchable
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
          hint="Joins B2B artist names, for example b2b, vs or &. Up to 10 characters."
        />
      </View>
    </>
  );
}

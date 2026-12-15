import { useState } from 'react';
import TextField from '../../TextField';
import { useStyles } from './styles';

/** Name field with a local draft so a trimmed commit never eats a typed space. Commits on every change: Save does not blur the field, so an end-editing commit would be lost. */
export default function NameInput({ label, value, onCommit }: { label: string; value: string; onCommit: (v: string) => void }) {
  const styles = useStyles();
  const [draft, setDraft] = useState(value);
  return (
    <TextField
      style={styles.nameInput}
      value={draft}
      onChangeText={(v) => {
        setDraft(v);
        onCommit(v);
      }}
      placeholder="Unnamed"
      autoCorrect={false}
      accessibilityLabel={`Name of ${label}`}
    />
  );
}

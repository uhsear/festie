import { useState } from 'react';
import { Text } from 'react-native';
import { parseLatLng, LAT_LNG_ERROR } from '@festie/shared/utils';
import AppPressable from '../../AppPressable';
import { LabeledTextInput } from '..';
import { useStyles } from './styles';

interface CoordinateFieldProps {
  /** Field label, also the spoken name of the Use button's target, e.g. "Add point by coordinates". */
  label: string;
  onApply: (coord: { latitude: number; longitude: number }) => void;
}

/** Typed alternative to tapping the map, so keyboard and screen-reader users can place a point. */
export default function CoordinateField({ label, onApply }: CoordinateFieldProps) {
  const styles = useStyles();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const apply = () => {
    const parsed = parseLatLng(text);
    if (!parsed) {
      setError(LAT_LNG_ERROR);
      return;
    }
    setError(null);
    setText('');
    onApply(parsed);
  };
  return (
    <>
      <LabeledTextInput
        label={label}
        value={text}
        onChangeText={(v) => {
          setText(v);
          setError(null);
        }}
        placeholder="e.g. 28.53834, -81.37923"
        autoCapitalize="none"
        error={error}
      />
      <AppPressable
        onPress={apply}
        disabled={text.trim() === ''}
        style={[styles.armBtn, styles.zoneStartBtn, text.trim() === '' ? styles.btnDisabled : null]}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ disabled: text.trim() === '' }}
        accessibilityLabel={`${label}: use these coordinates`}
      >
        <Text style={styles.armBtnText}>Use</Text>
      </AppPressable>
    </>
  );
}

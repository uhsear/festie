import { ChoiceRow, type CheckboxProps } from './Checkbox';

/**
 * Radio of a form: disc of 24, and the whole row of at least 44 can be tapped.
 * Put the rows in a View with accessibilityRole="radiogroup".
 */
export default function Radio(props: CheckboxProps) {
  return <ChoiceRow {...props} role="radio" />;
}

import { useState, type ComponentProps, type Ref } from 'react';
import { View, type HostInstance } from 'react-native';
import TextField from './TextField';

type Props = ComponentProps<typeof TextField> & {
  label: string;
  /** From useWordsInView. The field takes it while it is in use and has a mistake under it. */
  wordsRef: Ref<HostInstance>;
};

/** The field for the five auth screens: a TextField that always carries a visible label. */
export default function AuthField({ wordsRef, ...props }: Props) {
  const [focused, setFocused] = useState(false);
  return (
    // The focus bubbles up from the input. Android removes a plain View, and then nothing can be measured.
    <View
      ref={focused && props.error ? wordsRef : undefined}
      collapsable={false}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <TextField {...props} />
    </View>
  );
}

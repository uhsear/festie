import type { ComponentProps } from 'react';
import TextField from './TextField';

type Props = ComponentProps<typeof TextField> & { label: string };

/** The field for the five auth screens: a TextField that always carries a visible label. */
export default function AuthField(props: Props) {
  return <TextField placeholder={undefined} {...props} />;
}

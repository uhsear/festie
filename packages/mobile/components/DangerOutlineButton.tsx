import Button, { type ButtonProps } from './Button';

/** Thin alias of Button's dangerOutline variant; new code uses `<Button variant="dangerOutline">`. */
export default function DangerOutlineButton(props: Omit<ButtonProps, 'variant'>) {
  return <Button {...props} variant="dangerOutline" />;
}

import type { ReactNode } from 'react';
import { View } from 'react-native';
import type { PictureName } from '@festie/shared/illustrations';
import EmptyState from './EmptyState';
import { makeStyles } from '../hooks/useTokens';

interface Props {
  picture?: PictureName;
  title: string;
  line: string;
  /** The buttons, the filled one first, each `size="lg"`. */
  children: ReactNode;
}

/** A screen before the app that ends a task, such as "Check your email": picture, words and buttons. The screen scrolls it and says it. */
export default function AuthDone({ picture, title, line, children }: Props) {
  const styles = useStyles();
  return (
    <View>
      <EmptyState page illustration={picture} title={title} message={line} align="top" />
      <View style={styles.buttons}>{children}</View>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  // The widest button gives the width of both.
  buttons: { alignSelf: 'center', maxWidth: '100%', marginTop: t.spacing[5], gap: t.spacing[2] },
}));

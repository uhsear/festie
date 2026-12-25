import { Text } from 'react-native';
import { makeStyles, typeScaleCap, typeStyle } from '../hooks/useTokens';
import DisplayWords from './DisplayWords';

/** Title of a sheet or a dialog card. */
export default function SheetTitle({ children }: { children: string }) {
  const styles = useStyles();
  return (
    <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={typeScaleCap('display-sm')}>
      <DisplayWords text={children} fontSize={styles.title.fontSize} />
    </Text>
  );
}

const useStyles = makeStyles((t) => ({
  title: {
    ...typeStyle('display-sm'),
    color: t.colors.text.primary,
  },
}));

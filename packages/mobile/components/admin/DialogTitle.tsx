import { Text } from 'react-native';
import { typeRoles } from '@festie/shared/tokens';
import { MAX_FONT_SCALE, makeStyles, typeStyle } from '../../hooks/useTokens';
import DisplayWords from '../DisplayWords';

/** The title of an admin question or sheet. */
export default function DialogTitle({ text }: { text: string }) {
  const styles = useStyles();
  return (
    <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
      <DisplayWords text={text} fontSize={typeRoles['display-sm'].size} />
    </Text>
  );
}

const useStyles = makeStyles((t) => ({
  title: { ...typeStyle('display-sm'), color: t.colors.text.primary },
}));

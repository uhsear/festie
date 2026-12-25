import type { ReactNode } from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import { makeStyles, typeStyle } from '../hooks/useTokens';

interface QuietFactProps {
  /** A decorative sign of 16 in `text.secondary`. */
  sign?: ReactNode;
  children: ReactNode;
  /** The value is an estimate: "about" stands in front. */
  about?: boolean;
}

/** One quiet fact in a line: small sign, secondary ink, no ground. */
export default function QuietFact({ sign, children, about = false }: QuietFactProps) {
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
  return (
    <View style={styles.row}>
      {sign ? (
        <View
          style={[styles.sign, { height: (styles.text.lineHeight ?? 18) * fontScale }]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {sign}
        </View>
      ) : null}
      <Text style={styles.text}>
        {about ? 'about ' : null}
        {children}
      </Text>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: 'row',
    flexShrink: 1,
    gap: t.spacing[2],
  },
  sign: {
    justifyContent: 'center',
  },
  text: {
    ...typeStyle('label', 400, { brandFace: true }),
    flexShrink: 1,
    color: t.colors.text.secondary,
  },
}));

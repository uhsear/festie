import { View } from 'react-native';
import { faceStack, faceStackLabel, type FacePerson } from '@festie/shared/utils/faces';
import { makeStyles } from '../hooks/useTokens';
import Avatar, { FaceCount, type FaceSize } from './Avatar';

interface FaceStackProps {
  people: FacePerson[];
  /** Discs, the number included. */
  max?: number;
  size?: FaceSize;
}

/** Several people: at most three discs, the last one a number. The spoken line has every name. */
export default function FaceStack({ people, max = 3, size = 32 }: FaceStackProps) {
  const styles = useStyles();
  if (people.length === 0) return null;
  const { shown, more } = faceStack(people, max);
  return (
    <View style={styles.stack} accessible accessibilityRole="image" accessibilityLabel={faceStackLabel(people)}>
      {shown.map((p, i) => (
        // An old face has no fill of its own, so the face under it would show through.
        <View key={i} style={[styles.face, i > 0 && styles.over]}>
          <Avatar name={p.name} image={p.image} old={p.old} size={size} decorative />
        </View>
      ))}
      {more ? (
        <View style={styles.over}>
          <FaceCount size={size}>{more}</FaceCount>
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  stack: {
    flexDirection: 'row',
  },
  face: {
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.bg.primary,
  },
  over: {
    marginLeft: -t.spacing[2],
  },
}));

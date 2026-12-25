import type { ReactElement, ReactNode } from 'react';
import { Text, View } from 'react-native';
import Animated, { FadeIn, LayoutAnimationConfig } from 'react-native-reanimated';
import { CREW_LEAD_COPY } from '@festie/shared/constants/crewLeadCopy';
import { duration } from '@festie/shared/tokens';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { makeStyles, typeScaleCap, typeStyle } from '../../hooks/useTokens';
import DisplayWords from '../DisplayWords';
import IconButton from '../IconButton';
import Sign from '../Sign';

interface CrewLeadProps {
  /** Decorative sign of 20 before the title. Colour it only when it is the flag. */
  sign?: ReactElement;
  /** The heading. Leave it out when the figure is the whole answer ("All settled up"). */
  title?: string;
  /** A small title above the figure, for an answer that is all in the figure ("You are owed"). */
  small?: boolean;
  /** A few quiet words about the title: "Next meeting point". */
  tag?: string;
  /** The one big answer: "8:00 PM", "in 12 days", "$158.16". An element goes inside a Text. */
  figure?: string | ReactElement;
  /** What stands on the line of the figure: "in 49 min, 6 min walk", or an element such as a StageName. */
  unit?: string | ReactElement;
  /** One QuietFact or more, or one plain line as a string. */
  facts?: ReactNode;
  /** The faces (FaceStack, size 24) and who they are. */
  people?: { faces: ReactNode; words: string };
  /** Opens the sheet of the three dots. */
  onMenu?: () => void;
  /** The ActionRow. With `inline`, one Button. */
  actions?: ReactNode;
  /** The title and one button on one line. */
  inline?: boolean;
}

/**
 * The answer at the top of a crew page: a title, one big figure, quiet facts and the last row. No box and no line.
 * utils/crewLead.ts in @festie/shared decides what leads. The web twin has the same props.
 */
export default function CrewLead({ sign, title, small, tag, figure, unit, facts, people, onMenu, actions, inline }: CrewLeadProps) {
  const styles = useStyles();
  const reduceMotion = useReduceMotion();
  const entering = reduceMotion ? undefined : FadeIn.duration(duration.fast);
  const heading = { accessibilityRole: 'header' } as const;

  return (
    <View style={[styles.lead, inline && styles.inline]}>
      {/* The key makes the words of another answer fade in. The first answer, and a figure that counts down, just stand there. */}
      <LayoutAnimationConfig skipEntering>
        <View style={[styles.head, inline && styles.headInline]}>
          <Animated.View key={title} entering={entering} style={styles.titleRow}>
            {title ? (
              <View style={styles.title}>
                {sign ? <View style={styles.sign} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">{sign}</View> : null}
                <Text
                  {...heading}
                  accessibilityLabel={title}
                  style={small ? styles.titleSmall : styles.titleWords}
                  maxFontSizeMultiplier={small ? undefined : typeScaleCap('display-sm')}
                >
                  {small ? title : <DisplayWords text={title} fontSize={styles.titleWords.fontSize} />}
                </Text>
              </View>
            ) : null}
            {tag ? <Text style={styles.quiet}>{tag}</Text> : null}
          </Animated.View>
          {onMenu ? (
            <IconButton
              sign={(size, color) => <Sign name="ellipsis-vertical" size={size} color={color} />}
              label={CREW_LEAD_COPY.menu(title ?? '')}
              onPress={onMenu}
              style={styles.menu}
            />
          ) : null}
        </View>
        {figure || facts || people ? (
          <Animated.View key={`${title} answer`} entering={entering}>
            {figure ? (
              <View style={[styles.figureRow, title && !small ? styles.below : null]}>
                <Text {...(title ? null : heading)} style={styles.figure} maxFontSizeMultiplier={typeScaleCap('display-lg')}>
                  {typeof figure === 'string' ? <DisplayWords text={figure} fontSize={styles.figure.fontSize} /> : figure}
                </Text>
                {typeof unit === 'string' ? <Text style={styles.quiet}>{unit}</Text> : unit}
              </View>
            ) : null}
            {facts ? <View style={[styles.facts, inline ? null : styles.below]}>{typeof facts === 'string' ? <Text style={styles.quiet}>{facts}</Text> : facts}</View> : null}
            {people ? (
              <View style={styles.people}>
                {/* The words say who it is, so the names are not read twice. */}
                <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">{people.faces}</View>
                <Text style={styles.quiet}>{people.words}</Text>
              </View>
            ) : null}
          </Animated.View>
        ) : null}
      </LayoutAnimationConfig>
      {actions ? <View style={inline ? null : styles.actions}>{actions}</View> : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  lead: { paddingTop: t.spacing[6] },
  inline: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: t.spacing[3] },
  head: { flexDirection: 'row', alignItems: 'flex-start' },
  headInline: { flexGrow: 1, flexShrink: 1 },
  titleRow: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: t.spacing[3] },
  title: { flexDirection: 'row', alignItems: 'flex-start', gap: t.spacing[2], flexShrink: 1, marginRight: 'auto' },
  // As high as one line of the title, so the sign stands in the middle of the first line.
  sign: { minHeight: typeStyle('display-sm').lineHeight, justifyContent: 'center' },
  titleWords: { ...typeStyle('display-sm'), color: t.colors.text.primary, flexShrink: 1 },
  titleSmall: { ...typeStyle('label', 600, { brandFace: true }), color: t.colors.text.secondary, flexShrink: 1 },
  quiet: { ...typeStyle('label', 400, { brandFace: true }), color: t.colors.text.secondary, flexShrink: 1 },
  // 44 to tap, in the height of the title line. The dots end at the edge of the page column.
  menu: { marginVertical: -10, marginRight: -t.spacing[3] },
  below: { marginTop: t.spacing[2] },
  figureRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 10 },
  figure: { ...typeStyle('display-lg', 700, { tabular: true }), color: t.colors.text.primary, flexShrink: 1 },
  facts: { gap: 6 },
  people: { marginTop: t.spacing[2], flexDirection: 'row', alignItems: 'center', gap: 10 },
  actions: { marginTop: t.spacing[4] },
}));

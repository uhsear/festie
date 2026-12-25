import type { ReactNode } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { DAY_COPY } from '@festie/shared/constants/dayCopy';
import { GUIDE_BUTTON } from '@festie/shared/constants/guideCopy';
import { fontSize } from '@festie/shared/tokens';
import type { LeadWords } from '@festie/shared/utils/dayRows';
import { resolveStageColor } from '@festie/shared/utils/stageColor';
import { makeStyles, typeScaleCap, typeStyle, useTokens } from '../../hooks/useTokens';
import { RowOpenButton } from '../ArtistName';
import Button from '../Button';
import DisplayWords from '../DisplayWords';
import LiveText from '../LiveText';
import Sign from '../Sign';

export interface NextLeadProps extends LeadWords {
  /** list: over the lineup, the whole block opens Now & Next. page: on Now & Next, with the way to the stage. */
  size: 'list' | 'page';
  /** The label and the big answer of nextLead(). */
  label: string;
  big: string;
  name: string;
  stageName?: string | null;
  stageColor?: string | null;
  /** list: Now & Next. page: the set. */
  onOpen: () => void;
  /** "2 min walk". Only on the page, like all that follows. */
  walk?: string | null;
  /** A stack of the faces of the crew members who go. */
  faces?: ReactNode;
  /** "jordan, sam and 3 more go". */
  crewLine?: string | null;
  /** Without it there is no way to show: the stage has no place on the map. */
  onGuide?: () => void;
}

const HIDDEN = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const;

/** The first thing on the lineup and on Now & Next: which set, and how long until it starts. It stands on the page, without a box. */
export default function NextLead({ size, label, big, name, stageName, stageColor, spoken, leaveNow, timing, onOpen, walk, faces, crewLine, onGuide }: NextLeadProps) {
  const t = useTokens();
  const s = useStyles();
  const { width } = useWindowDimensions();
  const small = width < 360;

  const leave = leaveNow ? (
    <View style={s.leave}>
      <Sign name="footprints" size={t.iconSize.md} color={t.colors.accent.amber} />
      <LiveText kind="status" style={s.leaveText}>
        {DAY_COPY.leaveNow}
      </LiveText>
    </View>
  ) : null;
  const stage = stageName ? (
    <View style={s.stage}>
      <View style={[s.rail, { backgroundColor: resolveStageColor(stageColor, t.colors.text.muted) }]} />
      <Text style={s.stageName}>{stageName}</Text>
    </View>
  ) : null;

  if (size === 'list') {
    return (
      <View style={s.list}>
        <RowOpenButton style={StyleSheet.absoluteFill} onPress={onOpen} accessibilityLabel={spoken} />
        <View style={s.listWords} pointerEvents="none" {...HIDDEN}>
          <Text style={s.quiet}>{label}</Text>
          <Text style={s.nameSm} numberOfLines={2} maxFontSizeMultiplier={typeScaleCap('display-sm')}>
            <DisplayWords text={name} fontSize={fontSize[20]} />
          </Text>
          <View style={s.answer}>
            <Text style={s.bigLg} maxFontSizeMultiplier={typeScaleCap('display-lg')}>
              <DisplayWords text={big} fontSize={fontSize[32]} />
            </Text>
            {leave}
            {stage}
          </View>
        </View>
        <View style={s.chevron} pointerEvents="none">
          <Sign name="chevron-right" size={t.iconSize.lg} color={t.colors.text.secondary} />
        </View>
      </View>
    );
  }

  return (
    <View style={[s.page, small && s.pageSmall]}>
      <Text style={s.quiet}>{label}</Text>
      <View style={s.nameBox}>
        <RowOpenButton style={StyleSheet.absoluteFill} onPress={onOpen} accessibilityLabel={name} />
        <Text style={s.name} numberOfLines={3} maxFontSizeMultiplier={typeScaleCap('heading')} pointerEvents="none" {...HIDDEN}>
          <DisplayWords text={name} fontSize={fontSize[24]} />
        </Text>
      </View>
      {/* Under 360 the answer gets smaller where one line at 48 has no room, and never breaks. */}
      <Text
        style={s.bigXl}
        numberOfLines={small ? 1 : undefined}
        adjustsFontSizeToFit={small}
        minimumFontScale={0.5}
        maxFontSizeMultiplier={small ? 1 : typeScaleCap('display-xl')}
      >
        <DisplayWords text={big} fontSize={fontSize[48]} />
      </Text>
      {leave}
      {stage ? (
        <View style={s.where}>
          {stage}
          {walk ? <Text style={s.quiet}>{walk}</Text> : null}
        </View>
      ) : null}
      {crewLine ? (
        <View style={s.crew}>
          {faces}
          <Text style={[s.quiet, s.shrink]}>{crewLine}</Text>
        </View>
      ) : null}
      {onGuide ? (
        <View style={s.act}>
          <Button size="lg" fullWidth label={GUIDE_BUTTON.guide} icon={(side, color) => <Sign name="arrow-up" size={side} color={color} />} onPress={onGuide} />
          {timing ? <Text style={s.quiet}>{timing}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  list: {
    paddingTop: t.spacing[3],
  },
  listWords: {
    gap: 2,
    paddingRight: 36,
  },
  chevron: {
    position: 'absolute',
    right: t.spacing[1],
    top: t.spacing[3],
    bottom: 0,
    justifyContent: 'center',
  },
  answer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 14,
    rowGap: t.spacing[1],
  },
  page: {
    paddingTop: t.spacing[5],
    gap: 6,
    maxWidth: 480,
  },
  pageSmall: {
    paddingTop: t.spacing[3],
    gap: t.spacing[1],
  },
  quiet: {
    ...typeStyle('label', 400, { brandFace: true }),
    color: t.colors.text.secondary,
  },
  shrink: {
    flexShrink: 1,
  },
  nameSm: {
    ...typeStyle('display-sm'),
    color: t.colors.text.primary,
  },
  // 44 to touch, and no more room on the page than its text.
  nameBox: {
    paddingVertical: t.spacing[2],
    marginVertical: -t.spacing[2],
  },
  name: {
    ...typeStyle('heading'),
    color: t.colors.text.primary,
  },
  bigLg: {
    ...typeStyle('display-lg', undefined, { tabular: true }),
    color: t.colors.text.primary,
  },
  bigXl: {
    ...typeStyle('display-xl', undefined, { tabular: true }),
    color: t.colors.text.primary,
  },
  leave: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  leaveText: {
    ...typeStyle('body', 600),
    color: t.colors.accent.amber,
    flexShrink: 1,
  },
  where: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 10,
    rowGap: t.spacing[1],
  },
  stage: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    flexShrink: 1,
  },
  rail: {
    width: 4,
    height: 14,
    borderRadius: t.radii.pill,
  },
  stageName: {
    ...typeStyle('label', 400, { brandFace: true }),
    color: t.colors.text.primary,
    flexShrink: 1,
  },
  crew: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  act: {
    marginTop: 6,
    gap: t.spacing[2],
  },
}));

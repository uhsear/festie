/**
 * GuideToSet.tsx: "Guide me" to the stage of a set, with "There by about 9:42. Kestrel starts 9:45" under it. Not there
 * while the stage has no place on the map. The line needs a recent position, and this never asks for one.
 */
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { GUIDE_BUTTON } from '@festie/shared/constants/guideCopy';
import { useFestivalDataStore } from '@festie/shared/stores';
import type { FestivalSet } from '@festie/shared/types';
import {
  artistDisplayName, extractStagePins, formatClock, getSetTimeBounds, groupStagePins, haversineDistance, isFixRecent, logicalDayEndAt, resolveFestivalTimeZone,
} from '@festie/shared/utils';
import { setTiming, timingLine } from '@festie/shared/utils/guideWords';
import { useLastKnownFix } from '../../hooks/useLastKnownFix';
import { useNow } from '../../hooks/useNow';
import { MAX_FONT_SCALE } from '../../hooks/useTokens';
import { guideHref } from '../../lib/guideRoute';
import { leaveSheet } from '../../lib/leaveSheet';
import Button from '../Button';
import { nameInSentence, Note } from './GuidePanel';

/** A longer stage name turns the pill into a tall block at large text. */
const BUTTON_NAME_MAX = 24;

/** `named` puts the stage on the button, for a screen that shows more than one set. */
export default function GuideToSet({ set, named = false }: { set: FestivalSet; named?: boolean }) {
  const router = useRouter();
  const festival = useFestivalDataStore((s) => s.currentFestival);
  const stages = useFestivalDataStore((s) => s.stages);
  const days = useFestivalDataStore((s) => s.days);
  const nowMs = useNow(60_000);
  const fix = useLastKnownFix();
  // Stages on one point share a placeholder from before the site plan, so nobody can be led there.
  const stage = groupStagePins(extractStagePins(festival && { ...festival, stages })).placed.find((p) => p.id === set.stageId);
  if (!stage) return null;

  const spoken = `${GUIDE_BUTTON.guide} to ${stage.label}`;
  const timeZone = resolveFestivalTimeZone(festival);
  const bounds = getSetTimeBounds(set, days, timeZone);
  const timing = bounds && fix.coord && isFixRecent(fix.at, nowMs)
    ? setTiming(haversineDistance(fix.coord, stage), nowMs, bounds, logicalDayEndAt(days, nowMs, timeZone))
    : null;
  return (
    <View>
      <Button
        label={named ? `${GUIDE_BUTTON.guide} to ${nameInSentence(stage.label, BUTTON_NAME_MAX)}` : GUIDE_BUTTON.guide}
        icon="arrow-up"
        accessibilityLabel={spoken}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        onPress={() => leaveSheet(() => router.push(guideHref(`stage:${stage.id}`)))}
      />
      {timing && bounds ? (
        <Note
          text={timingLine({ artist: artistDisplayName(set, festival?.b2bSeparator), ...bounds }, timing, (ms) => formatClock(ms, timeZone))}
          icon={timing.state === 'tight' || timing.state === 'late' ? 'triangle-alert' : 'clock'}
        />
      ) : null}
    </View>
  );
}

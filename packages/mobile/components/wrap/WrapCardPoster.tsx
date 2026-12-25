import { useMemo } from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { WrapCard } from '@festie/shared/types';
import { wrapCardPoster } from '@festie/shared/utils/sharePoster';
import { RATING_IONICON } from '../../lib/ratingIcon';
import ScheduleImagePoster from '../ScheduleImagePoster';

interface Props {
  card: WrapCard;
  festivalName: string;
  byline?: string | null;
  handle?: string | null;
  /** See ScheduleImagePoster. */
  pointScale?: number;
}

/** One Wrap card in the frame of the exported schedule (1080x1920), with the app's own sign for each rating. */
export default function WrapCardPoster({ card, festivalName, byline, handle, pointScale = 1 }: Props) {
  const model = useMemo(() => wrapCardPoster({ card, festivalName, byline, handle }), [card, festivalName, byline, handle]);
  const u = (model.width * pointScale) / 100;
  return (
    <ScheduleImagePoster model={model} pointScale={pointScale}>
      {model.ratings.map((r) => (
        <View key={r.y} style={{ position: 'absolute', left: r.x * u, top: r.y * u }}>
          <Ionicons name={RATING_IONICON[r.rating] ?? 'trophy'} size={r.s * u} color={r.color} />
        </View>
      ))}
    </ScheduleImagePoster>
  );
}

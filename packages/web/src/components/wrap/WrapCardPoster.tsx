import { useMemo } from 'react';
import { Trophy } from 'lucide-react';
import type { WrapCard } from '@festie/shared/types';
import { wrapCardPoster } from '@festie/shared/utils/sharePoster';
import { RATING_META } from '../../lib/ratingIcon';
import PosterFrame from './PosterFrame';

interface Props {
  card: WrapCard;
  festivalName: string;
  byline?: string | null;
  handle?: string | null;
}

/** One Wrap card on the 1080x1920 poster frame, with the app's own sign for each rating. */
export default function WrapCardPoster({ card, festivalName, byline, handle }: Props) {
  const model = useMemo(() => wrapCardPoster({ card, festivalName, byline, handle }), [card, festivalName, byline, handle]);
  const u = model.width / 100;
  return (
    <PosterFrame model={model}>
      {model.ratings.map((r) => {
        const Icon = RATING_META[r.rating]?.Icon ?? Trophy;
        return <Icon key={r.y} data-poster="rating" size={r.s * u} color={r.color} style={{ position: 'absolute', left: r.x * u, top: r.y * u }} aria-hidden="true" />;
      })}
    </PosterFrame>
  );
}

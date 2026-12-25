// @ts-expect-error -- @types/react-dom is not a mobile dependency; the calls below are typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WrapCard } from '@festie/shared/types';
import { qrPosterLayout } from '@festie/shared/utils/qrPoster';
import { wrapCardPoster } from '@festie/shared/utils/sharePoster';
import FestivalLinkPoster from '../components/manage/FestivalLinkPoster';
import WrapCardPoster from '../components/wrap/WrapCardPoster';
import { RATING_IONICON } from '../lib/ratingIcon';
import { read } from './read-source';

/**
 * The frame draws the shared model (poster-same-picture.test.ts). These are the parts that the phone draws on top of
 * it: the sign of each rating and the QR code. The web twins are WrapCardPoster.test.tsx and FestivalLinkPoster.test.tsx.
 */
const h = vi.hoisted(() => ({ drawn: [] as unknown[], scales: [] as unknown[] }));

vi.mock('react-native', () => ({
  View: ({ style, children }: { style: object; children: ReactNode }) => {
    h.drawn.push(style);
    return children;
  },
}));
vi.mock('@expo/vector-icons', () => ({ Ionicons: (props: object) => void h.drawn.push(props) }));
vi.mock('react-native-qrcode-svg', () => ({ default: (props: object) => void h.drawn.push(props) }));
vi.mock('react-native-qrcode-svg/src/genMatrix', () => ({ default: () => [] }));
vi.mock('../components/ScheduleImagePoster', () => ({
  default: ({ pointScale, children }: { pointScale?: number; children?: ReactNode }) => {
    h.scales.push(pointScale);
    return children;
  },
}));

const card: WrapCard = {
  kind: 'top',
  kicker: 'YOUR TOP SETS',
  headline: 'Artist One',
  folds: [{ rows: [{ name: 'Artist Two', line: 'Tent · Sat', rating: 4 }, { name: 'Artist Three', line: 'Main · Sun', rating: 3 }] }],
};

describe('what the phone draws on top of a share picture', () => {
  beforeEach(() => {
    h.drawn.length = 0;
    h.scales.length = 0;
  });

  // The size of a saved file and of a small preview.
  it.each([1, 1 / 4])('puts the sign of each rating where the shared model says, at scale %s', (pointScale) => {
    renderToStaticMarkup(<WrapCardPoster card={card} festivalName="Coachella" pointScale={pointScale} />);
    const { ratings, width } = wrapCardPoster({ card, festivalName: 'Coachella' });
    const u = (width * pointScale) / 100;
    expect(ratings.map((r) => RATING_IONICON[r.rating])).toEqual(['happy', 'thumbs-up']);
    expect(h.drawn).toEqual(
      ratings.flatMap((r) => [
        { position: 'absolute', left: r.x * u, top: r.y * u },
        { name: RATING_IONICON[r.rating], size: r.s * u, color: r.color },
      ]),
    );
    expect(h.scales).toEqual([pointScale]);
  });

  it('draws the QR code in the white place that the shared layout keeps free for it', () => {
    const [name, link] = ['Moonlit Orchard Fest 2027', 'https://festie.us/f/moonlit-orchard-2027'];
    renderToStaticMarkup(<FestivalLinkPoster name={name} dates={null} link={link} />);
    const { code, width, ink, ground } = qrPosterLayout(name, link, null);
    const u = width / 100;
    expect(h.drawn).toEqual([
      { position: 'absolute', left: code.x * u, top: code.y * u },
      { value: link, size: code.size * u, color: ink, backgroundColor: ground, ecl: 'M' },
    ]);
  });

  it('draws both previews of the Wrap screen at the size of their box, not at the size of the file', () => {
    const wrap = read('app/wrap.tsx');
    expect(wrap).toMatch(/<PosterPreview width=\{cardW\}>\s*<WrapCardPoster [^>]*pointScale=\{cardW \/ POSTER_W\} \/>/);
    expect(wrap).toMatch(/<PosterPreview width=\{posterW\} caption>\s*<CrewWrapPoster [^>]*pointScale=\{posterW \/ POSTER_W\} \/>/);
  });
});

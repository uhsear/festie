import { FESTIVAL_SHARE_COPY } from '@festie/shared/constants';
import { buildFestivalPageUrl } from '@festie/shared/utils';

/** Link that rides along with a shared poster; absent for a festival without a public page. */
export function wrapShareLink(slug: string | null | undefined, festivalName: string) {
  if (!slug) return undefined;
  return { text: FESTIVAL_SHARE_COPY.text(festivalName), url: buildFestivalPageUrl(slug, window.location.origin, 'share-wrap') };
}

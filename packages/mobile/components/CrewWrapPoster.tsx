import { useMemo } from 'react';
import type {
  CrewWrapOverlapPair,
  CrewWrapSeenTogether,
  CrewWrapMemberSummary,
  CrewWrapData,
} from '@festie/shared/types';
import { crewWrapPoster } from '@festie/shared/utils/sharePoster';
import PosterFrame from './wrap/PosterFrame';

// Re-export the shared types so existing importers (e.g. app/wrap.tsx) keep
// importing `CrewWrapData` from this component module unchanged.
export type { CrewWrapOverlapPair, CrewWrapSeenTogether, CrewWrapMemberSummary, CrewWrapData };

interface Props {
  crewName: string;
  festivalName: string;
  wrap: CrewWrapData;
  showMoney: boolean;
  byline?: string | null;
  /** See PosterFrame. */
  pointScale?: number;
}

/** The 1080x1920 crew recap: the crew's own flag, in the same frame as the Wrap cards. */
export default function CrewWrapPoster({ crewName, festivalName, wrap, showMoney, byline, pointScale }: Props) {
  const model = useMemo(
    () => crewWrapPoster({ crewName, festivalName, wrap, showMoney, byline }),
    [crewName, festivalName, wrap, showMoney, byline],
  );
  return <PosterFrame model={model} pointScale={pointScale} />;
}

import type { SosCrew } from '../constants/config';
import { useCrewStore } from '../stores/crewStore';
import { useFestivalStore } from '../stores/festivalStore';
import { crewFestivalName } from '../utils/crewPlan';

/** The crew that an SOS to `crewId` alerts, and its festival when that is not the selected one. */
export function useSosCrew(crewId: string | null | undefined): SosCrew {
  const crew = useCrewStore((s) => (s.activeCrew?.id === crewId ? s.activeCrew : s.crews.find((c) => c.id === crewId)));
  const currentFestival = useFestivalStore((s) => s.currentFestival);
  const selectedId = useFestivalStore((s) => s.currentFestival?.id ?? s.currentFestivalId);
  const festivals = useFestivalStore((s) => s.festivals);
  const elsewhere = !!crew?.festivalId && crew.festivalId !== selectedId;
  return {
    name: crew?.name,
    // An archived festival is not in the list.
    festivalName: elsewhere ? (crewFestivalName(crew, festivals, currentFestival) ?? 'another festival') : null,
  };
}

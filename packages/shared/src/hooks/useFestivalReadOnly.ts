import { useFestivalStore } from '../stores/festivalStore';
import { festivalForCrew } from '../utils/crewFestival';
import { isFestivalArchived } from '../utils/festivalArchive';
import { isFestivalOver } from '../utils/festivalTime';

/** True while the festival on screen is archived: write controls hide or disable and the app shows the read-only banner. */
export function useFestivalReadOnly(): boolean {
  return useFestivalStore((state) => isFestivalArchived(state.currentFestival));
}

/**
 * True once the festival on screen is over or archived: offers to plan ahead hide, while records stay editable until
 * it is archived. With a crew it answers for the crew's festival; a crew of another festival reads as not ended.
 */
export function useFestivalEnded(crew?: { festivalId?: string | null } | null): boolean {
  return useFestivalStore((state) => {
    const festival = festivalForCrew(crew, state.currentFestival);
    return isFestivalArchived(festival) || isFestivalOver(festival, state.days);
  });
}

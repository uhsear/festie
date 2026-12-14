import { useFestivalStore } from '../stores/festivalStore';
import { isFestivalArchived } from '../utils/festivalArchive';

/** True while the festival on screen is archived: write controls hide or disable and the app shows the read-only banner. */
export function useFestivalReadOnly(): boolean {
  return useFestivalStore((state) => isFestivalArchived(state.currentFestival));
}

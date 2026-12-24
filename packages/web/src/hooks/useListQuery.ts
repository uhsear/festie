import { useDeferredValue } from 'react';
import { useFestivalStore } from '@festie/shared/stores';

/**
 * The schedule search text for everything that follows the list: the cards, the grid, the count and the empty state.
 * It lets the typed letter paint first, and React drops an unfinished list when the next letter arrives. Every reader
 * must use it, so they all change in one commit. Only the search input and the Filters badge read the store directly.
 */
export function useListQuery(): string {
  return useDeferredValue(useFestivalStore((s) => s.searchQuery));
}

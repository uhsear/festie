import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useFestivalStore } from '@festie/shared/stores';
import { useListQuery } from './useListQuery';

it('renders the typed letter with the old list first, then the list', () => {
  const seen: string[] = [];
  renderHook(() => {
    const typed = useFestivalStore((s) => s.searchQuery);
    const listed = useListQuery();
    seen.push(`${typed}|${listed}`);
  });
  act(() => useFestivalStore.getState().setSearchQuery('a'));
  expect(seen).toEqual(['|', 'a|', 'a|a']);
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import type { Crew } from '@festie/shared/types';
import { api } from '@festie/shared/services/api';
import { useAuthStore, useCrewStore, useFestivalStore } from '@festie/shared/stores';
import { resetCrewRevalidation } from '@festie/shared/hooks/useActiveCrew';
import { ToastProvider } from '../lib/toastContext';
import { renderWithQueryClient } from '../test-utils';
import { router as appRouter } from '../router';
import CrewView from './crew';

// The stores, the active-crew hook and the URL parsing are real; only the page body is stubbed.
vi.mock('../components/crew/CrewTabContent', () => ({
  default: ({ crewId, focusSosUserId }: { crewId: string; focusSosUserId?: string }) => (
    <div data-testid="open-crew">{`${crewId} sos=${focusSosUserId ?? 'none'}`}</div>
  ),
}));
vi.mock('../components/features/CrewSelector', () => ({
  default: ({ crews, onSelectCrew }: { crews: Crew[]; onSelectCrew: (id: string) => void }) =>
    crews.map((c) => (
      <button key={c.id} onClick={() => onSelectCrew(c.id)}>
        {`Pick ${c.id}`}
      </button>
    )),
}));

const crewA = { id: 'crew-a', name: 'A', festivalId: 'f-a', members: [] } as unknown as Crew;
const crewB = { id: 'crew-b', name: 'B', festivalId: 'f-b', members: [] } as unknown as Crew;
const SOS_LINK = '/crew?sos=u9&crew=crew-a';

let crewAError: Error | null;
let get: ReturnType<typeof vi.spyOn>;

function open(href: string) {
  const rootRoute = createRootRoute();
  const crewRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/crew',
    component: CrewView,
    validateSearch: appRouter.routesByPath['/crew'].options.validateSearch as (s: Record<string, unknown>) => object,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([crewRoute]),
    history: createMemoryHistory({ initialEntries: [href] }),
  });
  renderWithQueryClient(
    <ToastProvider>
      <RouterProvider router={router as never} />
    </ToastProvider>,
  );
  return router;
}

const openCrew = async (text: string) => waitFor(() => expect(screen.getByTestId('open-crew')).toHaveTextContent(text));
const selectsOf = (id: string) => get.mock.calls.filter(([path]: unknown[]) => path === `/crews/${id}`).length;

describe('an SOS or check-in browser alert on /crew', () => {
  beforeEach(() => {
    crewAError = null;
    resetCrewRevalidation();
    get = vi.spyOn(api, 'get').mockImplementation((async (path: string) => {
      if (path === '/crews') return [crewB, crewA];
      if (path === '/crews/crew-b') return crewB;
      if (path === '/crews/crew-a') {
        if (crewAError) throw crewAError;
        return crewA;
      }
      return [];
    }) as typeof api.get);
    useAuthStore.setState({ user: { id: 'u1', username: 'me' } as never });
    useFestivalStore.setState({ currentFestivalId: 'f-b', currentFestival: { id: 'f-b', name: 'B Fest' } as never, festivals: [{ id: 'f-b' }] as never });
    useCrewStore.setState({ crews: [crewB, crewA], activeCrew: crewB, crewLoading: false });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    useCrewStore.setState({ crews: [], activeCrew: null, crewLoading: false });
    useAuthStore.setState({ user: null });
  });

  it('opens the crew of the alert while another crew is selected, and drops only the crew param', async () => {
    const router = open(SOS_LINK);
    await openCrew('crew-a sos=u9');
    expect(router.state.location.search).toMatchObject({ sos: 'u9' });
    expect(router.state.location.href).not.toContain('crew=');
  });

  it('opens the crew when the alert arrives on a crew page that is already open', async () => {
    const router = open('/crew');
    await openCrew('crew-b sos=none');
    act(() => router.history.push('/crew?tab=find&crew=crew-a'));
    await openCrew('crew-a sos=none');
  });

  it('opens the crew on a cold start with no crews loaded yet', async () => {
    useCrewStore.setState({ crews: [], activeCrew: null });
    open(SOS_LINK);
    await waitFor(() => expect(useCrewStore.getState().crews).toHaveLength(2));
    await openCrew('crew-a sos=u9');
    expect(useCrewStore.getState().activeCrew?.id).toBe('crew-a');
  });

  it('falls back to a crew the user is still in when they have left the alert crew', async () => {
    crewAError = Object.assign(new Error('Not a crew member'), { status: 403 });
    const router = open(SOS_LINK);
    await waitFor(() => expect(useCrewStore.getState().crews.map((c) => c.id)).toEqual(['crew-b']));
    await openCrew('crew-b');
    expect(selectsOf('crew-a')).toBe(1);
    expect(router.state.location.href).not.toContain('crew=');
  });

  it('says so when the crew cannot be loaded', async () => {
    crewAError = Object.assign(new Error('signal timed out'), { name: 'AbortError' });
    open(SOS_LINK);
    expect(await screen.findByText("Couldn't select crew. Try again.")).toBeInTheDocument();
  });

  it('keeps a crew the user picks after the alert, also after a reload', async () => {
    const router = open(SOS_LINK);
    await openCrew('crew-a');
    fireEvent.click(screen.getByRole('button', { name: 'Pick crew-b' }));
    await openCrew('crew-b');
    const { href } = router.state.location;
    cleanup();
    open(href);
    await openCrew('crew-b');
    expect(selectsOf('crew-a')).toBe(1);
  });

  it('does not reload a crew that is already open', async () => {
    useCrewStore.setState({ activeCrew: crewA });
    const router = open(SOS_LINK);
    await waitFor(() => expect(router.state.location.href).not.toContain('crew='));
    await openCrew('crew-a sos=u9');
    // The one read is useActiveCrew's own refresh of the crew on screen.
    expect(selectsOf('crew-a')).toBe(1);
  });
});

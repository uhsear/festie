import { describe, it, expect } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import {
  RouterProvider,
  Outlet,
  createRouter,
  createRootRoute,
  createRoute,
  createMemoryHistory,
} from '@tanstack/react-router';
import PageTransition from './PageTransition';

let release: () => void = () => {};

function setup(initial: string) {
  const root = createRootRoute({
    component: () => (
      <PageTransition>
        <Outlet />
      </PageTransition>
    ),
  });
  const page = (path: string, label: string) =>
    createRoute({ getParentRoute: () => root, path, component: () => <p data-testid="page">{label}</p> });
  const slow = createRoute({
    getParentRoute: () => root,
    path: '/slow',
    loader: () => new Promise<void>((resolve) => { release = resolve; }),
    component: () => <p data-testid="page">Slow</p>,
  });
  const router = createRouter({
    routeTree: root.addChildren([page('/a', 'A'), page('/b', 'B'), page('/set/$id', 'Set'), slow]),
    history: createMemoryHistory({ initialEntries: [initial] }),
  });
  render(<RouterProvider router={router} />);
  return router;
}

// The test router is not the app's registered router, so its paths do not type-check.
const go = (router: { navigate: (o: never) => Promise<void> }, to: string, search?: object) =>
  router.navigate({ to, search } as never);

const wrapper = () => screen.getByTestId('page').parentElement;

describe('PageTransition', () => {
  it('renders its children inside the fade wrapper', async () => {
    setup('/a');
    expect(await screen.findByText('A')).toBeInTheDocument();
    expect(wrapper()).toHaveClass('page-fade-in');
  });

  it('remounts the wrapper when the route changes', async () => {
    const router = setup('/a');
    await screen.findByText('A');
    const first = wrapper();
    await act(() => go(router, '/b'));
    await screen.findByText('B');
    expect(wrapper()).not.toBe(first);
  });

  it('does not remount the old page while the next route is still loading', async () => {
    const router = setup('/a');
    await screen.findByText('A');
    const first = wrapper();
    let nav: Promise<void> = Promise.resolve();
    act(() => { nav = go(router, '/slow'); });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(router.state.status).toBe('pending');
    expect(screen.getByText('A')).toBeInTheDocument();
    expect(wrapper()).toBe(first);
    await act(async () => { release(); await nav; });
    await screen.findByText('Slow');
    expect(wrapper()).not.toBe(first);
  });

  it('keeps the wrapper when only the search changes', async () => {
    const router = setup('/a');
    await screen.findByText('A');
    const first = wrapper();
    await act(() => go(router, '/a', { day: '2' }));
    expect(router.state.location.search).toEqual({ day: '2' });
    expect(wrapper()).toBe(first);
  });

  it('remounts the wrapper when only a path param changes', async () => {
    const router = setup('/set/a');
    await screen.findByText('Set');
    const first = wrapper();
    await act(() => go(router, '/set/b'));
    expect(router.state.location.pathname).toBe('/set/b');
    expect(wrapper()).not.toBe(first);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, Outlet, RouterProvider, createBrowserHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import LineupImport from './LineupImport';

vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast: vi.fn(), toastError: vi.fn() }) }));
const api = vi.hoisted(() => ({ preview: vi.fn(), commit: vi.fn(), history: vi.fn() }));
vi.mock('@festie/shared/services/lineupImport', () => ({ lineupImportApi: api }));

const counts = { new: 1, changed: 0, unchanged: 0, error: 0, skipped: 0, newStages: 0, newDays: 0, missingFromFile: 0 };
const plan = { festivalName: 'Fest', counts, rows: [], newStages: [], newDays: [], missingFromFile: [], problems: [], stages: [], days: [] };

let history: ReturnType<typeof createBrowserHistory>;
afterEach(() => history.destroy());

async function open() {
  const root = createRootRoute({
    component: () => (
      <>
        <Link to="/cards">Details</Link>
        <Outlet />
      </>
    ),
  });
  const page = createRoute({
    getParentRoute: () => root,
    path: '/',
    component: () => <LineupImport festivalId="f1" festivalName="Fest" scope="manage" />,
  });
  const details = createRoute({ getParentRoute: () => root, path: '/cards', component: () => <p>details page</p> });
  // The browser history, because only that one holds a reload back.
  window.history.replaceState(null, '', '/');
  history = createBrowserHistory();
  render(<RouterProvider router={createRouter({ routeTree: root.addChildren([page, details]), history })} />);
  return screen.findByRole('textbox');
}

const paste = (box: HTMLElement) => fireEvent.change(box, { target: { value: 'Kai\nMira' } });
const leave = () => userEvent.click(screen.getByRole('link', { name: 'Details' }));

beforeEach(() => {
  api.history.mockResolvedValue({ festivalName: 'Fest', imports: [] });
  api.preview.mockResolvedValue(plan);
  api.commit.mockResolvedValue({
    committed: true,
    plan,
    result: { importId: 'i1', created: 0, updated: 0, unchanged: 0, skipped: 0, newStages: 0, newDays: 0, announced: 2, spotifyMatched: 0, rows: [], warnings: [] },
  });
});

describe('leaving a half-done lineup import', () => {
  it('asks first, keeps the pasted text after Cancel, and leaves after Discard', async () => {
    const box = await open();
    paste(box);
    await leave();
    expect(await screen.findByRole('dialog', { name: 'Discard changes?' })).toHaveTextContent('Your changes in Fest are not saved.');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('textbox')).toHaveValue('Kai\nMira');
    await leave();
    await userEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(await screen.findByText('details page')).toBeInTheDocument();
  });

  it('asks in the preview, and before a reload', async () => {
    paste(await open());
    await userEvent.click(screen.getByRole('button', { name: 'Check as a list of names' }));
    await screen.findByRole('button', { name: 'Import' });
    const reload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(reload);
    expect(reload.defaultPrevented).toBe(true);
    await leave();
    expect(await screen.findByRole('dialog', { name: 'Discard changes?' })).toBeInTheDocument();
  });

  it('does not ask with an empty box', async () => {
    await open();
    await leave();
    expect(await screen.findByText('details page')).toBeInTheDocument();
  });

  it('does not ask once the import is done', async () => {
    paste(await open());
    await userEvent.click(screen.getByRole('button', { name: 'Check as a list of names' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Import' }));
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    await screen.findByRole('heading', { name: 'Step 4 of 4: done' });
    await leave();
    expect(await screen.findByText('details page')).toBeInTheDocument();
  });
});

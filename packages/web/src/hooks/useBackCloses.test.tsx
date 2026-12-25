import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MODERATION_COPY } from '@festie/shared/constants';
import { useAuthStore, useFestivalStore } from '@festie/shared/stores';
import { makeFestivalSet } from '@festie/shared/test-fixtures/festivalSet';
import DetailPanel from '../components/features/DetailPanel';
import Dialog from '../components/ui/Dialog';
import Sheet from '../components/ui/Sheet';

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn(), useLocation: () => ({ pathname: '/cards' }) }));
// It loads from the server.
vi.mock('../components/features/AlsoPickedSection', () => ({ default: () => null }));
vi.mock('../lib/toastContext', () => ({ useToast: () => ({ toast: vi.fn(), toastError: vi.fn() }) }));

/** The watchers that would get the next Back, oldest first. */
let watching: { onclose: (() => void) | null }[];

/** Android's Back: the newest watcher closes, and it never works again. */
const back = () => act(() => watching.pop()!.onclose!());

function SheetWithDialog({ closeDisabled = false }: { closeDisabled?: boolean }) {
  const [sheet, setSheet] = useState(true);
  const [dialog, setDialog] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setSheet(true)}>Open again</button>
      <Sheet open={sheet} onOpenChange={setSheet} title="Set">
        <Dialog open={dialog} onOpenChange={setDialog} title="Report" closeDisabled={closeDisabled}>
          <p>Body</p>
        </Dialog>
      </Sheet>
    </>
  );
}

// By its title and not by role and name: a sheet under a modal dialog is hidden from assistive technology, so it has no name.
const isOpen = (title: string) => screen.queryByText(title)?.closest<HTMLElement>('[role="dialog"]')?.dataset.state === 'open';

describe('useBackCloses', () => {
  beforeEach(() => {
    watching = [];
    vi.stubGlobal('CloseWatcher', class {
      onclose: (() => void) | null = null;
      constructor() {
        watching.push(this);
      }
      destroy() {
        watching = watching.filter((w) => w !== this);
      }
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('closes the dialog on top first, then the sheet, and then leaves Back to the browser', () => {
    render(<SheetWithDialog />);
    back();
    expect([isOpen('Report'), isOpen('Set')]).toEqual([false, true]);
    back();
    expect(isOpen('Set')).toBe(false);
    expect(watching).toEqual([]);
  });

  it('closes nothing while the dialog on top may not close', () => {
    render(<SheetWithDialog closeDisabled />);
    back();
    expect([isOpen('Report'), isOpen('Set')]).toEqual([true, true]);
    expect(watching).toHaveLength(1);
  });

  it('stops watching when the sheet closes in another way, and watches the next opening', async () => {
    render(<Sheet open onOpenChange={vi.fn()} title="Set"><p>Body</p></Sheet>).rerender(
      <Sheet open={false} onOpenChange={vi.fn()} title="Set"><p>Body</p></Sheet>,
    );
    await waitFor(() => expect(watching).toEqual([]));

    render(<SheetWithDialog />);
    back();
    back();
    fireEvent.click(screen.getByText('Open again'));
    expect(watching).toHaveLength(1);
  });

  it('closes the report dialog above the set panel first, and then the set panel', async () => {
    useAuthStore.setState({ user: { id: 'u1', username: 'asir' } } as never);
    useFestivalStore.setState({ currentFestival: { id: 'f1', name: 'Test Fest' } } as never);
    const onClose = vi.fn();
    render(<DetailPanel set={makeFestivalSet({ artist: 'Daft Punk' })} onClose={onClose} />);
    fireEvent.click(await screen.findByRole('button', { name: MODERATION_COPY.reportSetAction }));
    const report = await screen.findByRole('dialog', { name: MODERATION_COPY.reportSetTitle });
    // The form loads late, outside act: let Radix register it as the top layer.
    await act(async () => {});

    back();
    expect(report).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    back();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('adds nothing in a browser without CloseWatcher', () => {
    vi.stubGlobal('CloseWatcher', undefined);
    render(<SheetWithDialog />);
    expect([isOpen('Report'), isOpen('Set')]).toEqual([true, true]);
  });
});

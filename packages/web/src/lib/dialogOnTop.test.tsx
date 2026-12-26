import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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

const reactGlobal = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };

/** Taps `opener` and presses Escape as soon as a dialog with this title is in the page, before React has run its next task. */
async function openAndEscapeAtOnce(opener: HTMLElement, title: string) {
  // act() would run every task before it gives the control back, and hide the gap between them.
  reactGlobal.IS_REACT_ACT_ENVIRONMENT = false;
  await new Promise<void>((resolve) => {
    const seen = new MutationObserver(() => {
      if (!screen.queryByText(title, { selector: 'h2' })) return;
      seen.disconnect();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
      resolve();
    });
    seen.observe(document.body, { childList: true, subtree: true });
    opener.click();
  });
}

const isOpen = (title: string) =>
  screen.queryByText(title, { selector: 'h2' })?.closest<HTMLElement>('[role="dialog"]')?.dataset.state === 'open';

function Under({ shell: Shell, closeDisabled = false }: { shell: typeof Sheet | typeof Dialog; closeDisabled?: boolean }) {
  const [under, setUnder] = useState(true);
  const [top, setTop] = useState(false);
  return (
    <Shell open={under} onOpenChange={setUnder} title="Under">
      <button type="button" onClick={() => setTop(true)}>Open</button>
      <Dialog open={top} onOpenChange={setTop} title="Top" closeDisabled={closeDisabled}>
        <p>Body</p>
      </Dialog>
    </Shell>
  );
}

describe('Escape in the first moment of a dialog', () => {
  beforeEach(() => {
    useAuthStore.setState({ user: { id: 'u1', username: 'asir' } } as never);
    useFestivalStore.setState({ currentFestival: { id: 'f1', name: 'Test Fest' } } as never);
  });
  afterEach(() => {
    reactGlobal.IS_REACT_ACT_ENVIRONMENT = true;
  });

  it.each([['sheet', Sheet], ['dialog', Dialog]] as const)('closes the new dialog and keeps the %s under it', async (_, shell) => {
    render(<Under shell={shell} />);
    await openAndEscapeAtOnce(screen.getByText('Open'), 'Top');
    await waitFor(() => expect(isOpen('Top')).toBe(false));
    expect(isOpen('Under')).toBe(true);
    // The next one goes to the sheet, as always.
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(isOpen('Under')).toBe(false));
  });

  it('closes nothing when the new dialog may not close', async () => {
    render(<Under shell={Sheet} closeDisabled />);
    await openAndEscapeAtOnce(screen.getByText('Open'), 'Top');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect([isOpen('Top'), isOpen('Under')]).toEqual([true, true]);
  });

  it('closes the report form and keeps the set panel', async () => {
    const onClose = vi.fn();
    render(<DetailPanel set={makeFestivalSet({ artist: 'Daft Punk' })} onClose={onClose} />);
    await openAndEscapeAtOnce(await screen.findByRole('button', { name: MODERATION_COPY.reportSetAction }), MODERATION_COPY.reportSetTitle);
    await waitFor(() => expect(isOpen(MODERATION_COPY.reportSetTitle)).toBe(false));
    expect(onClose).not.toHaveBeenCalled();
  });
});

import type { ReactNode } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ActionRow, { YesNo } from './ActionRow';

const names = () => screen.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent);

describe('ActionRow', () => {
  it('reads main, second, quiet, and gives the main button the most width', () => {
    render(<ActionRow quiet={{ label: 'Skip' }} second={{ label: 'Copy code' }} main={{ label: 'Share link' }} />);
    expect(names()).toEqual(['Share link', 'Copy code', 'Skip']);
    expect(screen.getByRole('button', { name: 'Share link' })).toHaveClass('flex-[4_1_auto]');
    expect(screen.getByRole('button', { name: 'Copy code' })).toHaveClass('flex-auto');
  });

  // jsdom has no layout: wrap-reverse puts what does not fit above the first button.
  it('puts second on a line above main in a window under 680px high', () => {
    render(<ActionRow main={{ label: 'Save' }} second={{ label: 'Discard' }} />);
    expect(screen.getByRole('button', { name: 'Discard' })).toHaveClass('[@media(max-height:679px)]:basis-full');
    expect(screen.getByRole('button', { name: 'Save' }).parentElement).toHaveClass('flex-wrap-reverse');
  });

  it('speaks the full label while the short one shows', () => {
    render(<ActionRow main={{ label: 'Save 2 changes', short: 'Save 2' }} />);
    expect(screen.getByRole('button', { name: 'Save 2 changes' })).toHaveTextContent('Save 2');
  });

  it('is a plain row without `bar`', () => {
    render(<ActionRow main={{ label: 'Save' }} />);
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
  });
});

describe('ActionRow as a bar', () => {
  it('speaks the note', () => {
    render(<ActionRow bar="float" name="Unsaved changes" note="2 unsaved changes" main={{ label: 'Save 2 changes' }} />);
    expect(screen.getByRole('region', { name: 'Unsaved changes' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('2 unsaved changes');
  });

  it('says that it is saving and holds both buttons', () => {
    render(
      <ActionRow
        bar="float"
        main={{ label: 'Save 2 changes', short: 'Save 2', isLoading: true, loadingLabel: 'Saving…' }}
        second={{ label: 'Discard', disabled: true }}
      />,
    );
    expect(screen.getByRole('button', { name: 'Saving…' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: 'Discard' })).toBeDisabled();
  });

  it('keeps the failure in view, in place of the note', () => {
    render(
      <ActionRow
        bar="float"
        note="2 unsaved changes"
        failed={{ title: 'Couldn’t save', detail: 'No connection. Your 2 changes are kept.' }}
        main={{ label: 'Try again' }}
        second={{ label: 'Discard' }}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t saveNo connection. Your 2 changes are kept.');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('counts a selection and clears it', async () => {
    const onClear = vi.fn();
    render(<ActionRow bar="edge" selected={1000} onClear={onClear} main={{ label: 'Approve' }} />);
    expect(screen.getByRole('status')).toHaveTextContent('1,000 selected');
    await userEvent.click(screen.getByRole('button', { name: 'Clear selection' }));
    expect(onClear).toHaveBeenCalledOnce();
  });

  it('tells the page its height while it stands there, and not after it has gone', () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly tell: () => void) {}
        observe() {
          this.tell();
        }
        disconnect() {}
      },
    );
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(72);
    const told = () => document.documentElement.style.getPropertyValue('--sticky-bar-h');
    const page = (row: ReactNode) => (
      <>
        {/* jsdom has no stylesheet, and a bar that does not dock tells 0. */}
        <style>{'.sticky { position: sticky }'}</style>
        {row}
      </>
    );
    try {
      const { rerender } = render(page(<ActionRow main={{ label: 'Save' }} />));
      expect(told()).toBe('');
      for (const bar of ['float', 'edge'] as const) {
        rerender(page(<ActionRow bar={bar} main={{ label: 'Save' }} />));
        expect(told()).toBe('72px');
        rerender(page(<ActionRow main={{ label: 'Save' }} />));
        expect(told()).toBe('');
      }
    } finally {
      height.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});

describe('YesNo', () => {
  it('fills the act red when it destroys something, else in the main colour, and never Cancel', () => {
    const { rerender } = render(<YesNo no={{ label: 'Cancel' }} yes={{ label: 'Leave' }} danger />);
    expect(screen.getByRole('button', { name: 'Leave' })).toHaveClass('bg-accent-coral-strong');
    expect(screen.getByRole('button', { name: 'Cancel' })).not.toHaveClass('bg-accent-coral-strong');
    rerender(<YesNo no={{ label: 'Cancel' }} yes={{ label: 'Leave' }} />);
    expect(screen.getByRole('button', { name: 'Leave' })).toHaveClass('bg-accent-aqua');
    expect(screen.getByRole('button', { name: 'Leave' })).not.toHaveClass('bg-accent-coral-strong');
  });

  it('has Cancel first and the act second, in equal halves', () => {
    render(<YesNo no={{ label: 'Cancel' }} yes={{ label: 'Leave crew' }} danger />);
    expect(names()).toEqual(['Cancel', 'Leave crew']);
    screen.getAllByRole('button').forEach((b) => expect(b).toHaveClass('flex-[1_1_7.75rem]'));
  });

  it('runs one act on each button', async () => {
    const no = vi.fn();
    const yes = vi.fn();
    render(<YesNo no={{ label: 'Cancel', onClick: no }} yes={{ label: 'Leave', onClick: yes }} />);
    await userEvent.click(screen.getByRole('button', { name: 'Leave' }));
    expect(yes).toHaveBeenCalledOnce();
    expect(no).not.toHaveBeenCalled();
  });
});

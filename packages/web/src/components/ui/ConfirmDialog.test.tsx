import { useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ConfirmDialog from './ConfirmDialog';
import { useReauthPrompt } from '../../hooks/useReauthPrompt';

describe('ConfirmDialog busy', () => {
  it('disables Cancel and ignores Escape while busy', async () => {
    const onOpenChange = vi.fn();
    render(<ConfirmDialog open onOpenChange={onOpenChange} title="Delete" onConfirm={() => {}} busy />);
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    await userEvent.keyboard('{Escape}');
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it('disables the header Close button while busy', () => {
    render(<ConfirmDialog open onOpenChange={vi.fn()} title="Delete" onConfirm={() => {}} busy />);
    expect(screen.getByRole('button', { name: 'Close' })).toBeDisabled();
  });

  it('closes on Escape when idle', async () => {
    const onOpenChange = vi.fn();
    render(<ConfirmDialog open onOpenChange={onOpenChange} title="Delete" onConfirm={() => {}} />);
    await userEvent.keyboard('{Escape}');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe('ConfirmDialog error', () => {
  it('shows the failure inline as an alert and keeps the dialog open', () => {
    render(<ConfirmDialog open onOpenChange={vi.fn()} title="Delete" onConfirm={() => {}} error="Couldn't delete crew." />);
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't delete crew.");
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('renders no alert without an error', () => {
    render(<ConfirmDialog open onOpenChange={vi.fn()} title="Delete" onConfirm={() => {}} />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('ConfirmDialog with a password prompt', () => {
  it('hides while the prompt is open so only one dialog shows', async () => {
    let ask: () => Promise<unknown>;
    function Harness() {
      const reauth = useReauthPrompt();
      ask = reauth.ask;
      return (
        <>
          <ConfirmDialog open onOpenChange={() => {}} title="Delete Fest?" onConfirm={() => {}} busy />
          {reauth.reauthDialog}
        </>
      );
    }
    render(<Harness />);
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    act(() => {
      void ask();
    });
    expect(await screen.findByPlaceholderText('Password')).toBeInTheDocument();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.queryByText('Delete Fest?')).not.toBeInTheDocument();
  });

  it('comes back when the prompt is cancelled and the caller keeps it open', async () => {
    function Harness() {
      const [busy, setBusy] = useState(false);
      const reauth = useReauthPrompt();
      return (
        <>
          <ConfirmDialog
            open
            onOpenChange={() => {}}
            title="Delete Fest?"
            busy={busy}
            onConfirm={async () => {
              setBusy(true);
              await reauth.ask();
              setBusy(false);
            }}
          />
          {reauth.reauthDialog}
        </>
      );
    }
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByPlaceholderText('Password')).toBeInTheDocument();
    expect(screen.queryByText('Delete Fest?')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Delete Fest?')).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Password')).not.toBeInTheDocument();
  });
});

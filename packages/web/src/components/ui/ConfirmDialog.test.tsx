import { useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, act, waitFor } from '@testing-library/react';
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

  it('is a question: Cancel and the act are its only buttons, and both are off while busy', () => {
    render(<ConfirmDialog open onOpenChange={vi.fn()} title="Delete" onConfirm={() => {}} busy />);
    const buttons = screen.getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual(['Cancel', 'Working…']);
    expect(buttons[0]).toBeDisabled();
    expect(buttons[1]).toHaveAttribute('aria-disabled', 'true');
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

describe('ConfirmDialog open and close', () => {
  function Harness({ onConfirm = () => {} }: { onConfirm?: () => void }) {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          Sign out
        </button>
        <ConfirmDialog open={open} onOpenChange={setOpen} title="Sign out?" onConfirm={onConfirm} />
      </>
    );
  }

  it('renders nothing until it is opened', () => {
    render(<Harness />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('opens, closes on Cancel, gives focus back to the opener, and opens again', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(screen.getByRole('dialog', { name: 'Sign out?' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Sign out' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(screen.getByRole('dialog', { name: 'Sign out?' })).toBeInTheDocument();
  });

  it('runs onConfirm from the confirm button', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<Harness onConfirm={onConfirm} />);
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});

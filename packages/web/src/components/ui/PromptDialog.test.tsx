import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PromptDialog from './PromptDialog';

describe('PromptDialog', () => {
  const defaultProps = {
    open: true,
    onOpenChange: vi.fn(),
    title: 'Enter Name',
    onConfirm: vi.fn(),
  };

  it('focuses the input on open, not the Close button', async () => {
    render(<PromptDialog {...defaultProps} />);
    await waitFor(() => expect(screen.getByRole('textbox')).toHaveFocus());
  });

  it('names the field with fieldLabel and ties the description to it', () => {
    render(<PromptDialog {...defaultProps} fieldLabel="Invite code" description="Type the code" />);
    const input = screen.getByRole('textbox', { name: 'Invite code' });
    expect(input).toHaveAccessibleDescription('Type the code');
  });

  it('renders title when open', () => {
    render(<PromptDialog {...defaultProps} />);
    expect(screen.getByText('Enter Name')).toBeInTheDocument();
  });

  it('renders description when provided', () => {
    render(<PromptDialog {...defaultProps} description="Please provide a name" />);
    expect(screen.getByText('Please provide a name')).toBeInTheDocument();
  });

  it('renders with default confirm/cancel labels', () => {
    render(<PromptDialog {...defaultProps} />);
    expect(screen.getByRole('button', { name: 'OK' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
  });

  it('renders with custom confirm/cancel labels', () => {
    render(
      <PromptDialog
        {...defaultProps}
        confirmLabel="Save"
        cancelLabel="Dismiss"
      />,
    );
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dismiss' })).toBeInTheDocument();
  });

  it('renders placeholder', () => {
    render(<PromptDialog {...defaultProps} placeholder="Type here..." />);
    expect(screen.getByPlaceholderText('Type here...')).toBeInTheDocument();
  });

  it('renders default value', () => {
    render(<PromptDialog {...defaultProps} defaultValue="Hello" />);
    const input = screen.getByRole('textbox');
    expect(input).toHaveValue('Hello');
  });

  it('calls onConfirm with trimmed value on submit', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<PromptDialog {...defaultProps} onConfirm={onConfirm} />);

    const input = screen.getByRole('textbox');
    await user.type(input, '  test value  ');
    await user.click(screen.getByRole('button', { name: 'OK' }));

    expect(onConfirm).toHaveBeenCalledWith('test value');
  });

  it('does not call onConfirm when value is empty', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<PromptDialog {...defaultProps} onConfirm={onConfirm} />);

    await user.click(screen.getByRole('button', { name: 'OK' }));
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('does not call onConfirm when value is only whitespace', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<PromptDialog {...defaultProps} onConfirm={onConfirm} />);

    const input = screen.getByRole('textbox');
    await user.type(input, '   ');
    await user.click(screen.getByRole('button', { name: 'OK' }));
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('disables confirm button when value is empty', () => {
    render(<PromptDialog {...defaultProps} />);
    expect(screen.getByRole('button', { name: 'OK' })).toBeDisabled();
  });

  it('displays error message', () => {
    render(<PromptDialog {...defaultProps} error="Name already exists" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Name already exists');
  });

  it('styles the error with the danger token, not coral', () => {
    render(<PromptDialog {...defaultProps} error="Name already exists" />);
    const alert = screen.getByRole('alert');
    expect(alert.className).toContain('text-[var(--color-text-danger)]');
    expect(alert.className).not.toContain('text-accent-coral');
  });

  it('sets aria-invalid on input when error is present', () => {
    render(
      <PromptDialog {...defaultProps} defaultValue="test" error="Invalid" />,
    );
    const input = screen.getByRole('textbox');
    expect(input).toHaveAttribute('aria-invalid', 'true');
  });

  it('disables Cancel and ignores Escape when busy', async () => {
    const onOpenChange = vi.fn();
    render(<PromptDialog {...defaultProps} onOpenChange={onOpenChange} busy defaultValue="test" />);
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    await userEvent.setup().keyboard('{Escape}');
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('makes the input read-only, not disabled, when busy so keyboard focus stays', () => {
    render(
      <PromptDialog {...defaultProps} busy defaultValue="test" />,
    );
    const input = screen.getByRole('textbox');
    expect(input).toHaveAttribute('readonly');
    expect(input).not.toBeDisabled();
  });

  it('respects maxLength', () => {
    render(<PromptDialog {...defaultProps} maxLength={10} />);
    const input = screen.getByRole('textbox');
    expect(input).toHaveAttribute('maxLength', '10');
  });

  it('closes from Cancel, and has no Close button beside it', async () => {
    const onOpenChange = vi.fn();
    render(<PromptDialog {...defaultProps} onOpenChange={onOpenChange} />);
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('shows fieldLabel above the field', () => {
    render(<PromptDialog {...defaultProps} fieldLabel="Crew name" />);
    expect(screen.getByText('Crew name').tagName).toBe('LABEL');
  });

  it('does not render when closed', () => {
    render(<PromptDialog {...defaultProps} open={false} />);
    expect(screen.queryByText('Enter Name')).not.toBeInTheDocument();
  });

  it('resets value when dialog opens', async () => {
    const { rerender } = render(
      <PromptDialog {...defaultProps} open={false} defaultValue="initial" />,
    );
    rerender(
      <PromptDialog {...defaultProps} open={true} defaultValue="initial" />,
    );
    await waitFor(() => {
      expect(screen.getByRole('textbox')).toHaveValue('initial');
    });
  });

  it('focuses returnFocusTo on close when the control that opened it is gone', async () => {
    const opener = document.body.appendChild(document.createElement('button'));
    const fallback = document.body.appendChild(document.createElement('button'));
    opener.focus();
    const props = { ...defaultProps, returnFocusTo: () => fallback };
    const { rerender } = render(<PromptDialog {...props} />);
    await waitFor(() => expect(screen.getByRole('textbox')).toHaveFocus());
    opener.remove();
    rerender(<PromptDialog {...props} open={false} />);
    await waitFor(() => {
      document.querySelectorAll('[data-state="closed"]').forEach((el) => {
        fireEvent(el, Object.assign(new Event('animationend', { bubbles: true }), { animationName: getComputedStyle(el).animationName }));
      });
      expect(fallback).toHaveFocus();
    });
    fallback.remove();
  });

  describe('Paste button', () => {
    const parse = (t: string) => (t.startsWith('code:') ? t.slice(5) : null);
    // fireEvent, not userEvent: userEvent.setup() swaps in its own navigator.clipboard stub.
    function mockClipboard(readText: () => Promise<string>) {
      Object.defineProperty(navigator, 'clipboard', { value: { readText }, configurable: true });
    }

    it('is hidden without parsePaste or a clipboard API', () => {
      mockClipboard(async () => '');
      render(<PromptDialog {...defaultProps} />);
      expect(screen.queryByRole('button', { name: 'Paste' })).not.toBeInTheDocument();
      Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
      render(<PromptDialog {...defaultProps} parsePaste={parse} />);
      expect(screen.queryByRole('button', { name: 'Paste' })).not.toBeInTheDocument();
    });

    it('fills the field with the parsed clipboard text', async () => {
      const readText = vi.fn(async () => 'code:K7XQ2M');
      mockClipboard(readText);
      render(<PromptDialog {...defaultProps} parsePaste={parse} />);
      expect(readText).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Paste' }));
      await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue('K7XQ2M'));
    });

    it('leaves the field alone when the clipboard holds garbage', async () => {
      mockClipboard(async () => 'not a code');
      render(<PromptDialog {...defaultProps} parsePaste={parse} defaultValue="AB" />);
      fireEvent.click(screen.getByRole('button', { name: 'Paste' }));
      await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue('AB'));
    });

    it('changes nothing when clipboard permission is denied', async () => {
      const readText = vi.fn(async () => {
        throw new DOMException('denied', 'NotAllowedError');
      });
      mockClipboard(readText);
      render(<PromptDialog {...defaultProps} parsePaste={parse} defaultValue="AB" />);
      fireEvent.click(screen.getByRole('button', { name: 'Paste' }));
      await waitFor(() => expect(readText).toHaveBeenCalled());
      expect(screen.getByRole('textbox')).toHaveValue('AB');
    });
  });
});

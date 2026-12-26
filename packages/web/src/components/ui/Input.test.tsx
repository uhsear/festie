import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Input from './Input';

describe('Input', () => {
  describe('basic rendering', () => {
    it('renders a text input by default', () => {
      render(<Input aria-label="test" />);
      const input = screen.getByRole('textbox');
      expect(input).toBeInTheDocument();
      expect(input).toHaveAttribute('type', 'text');
    });

    it('renders with a label', () => {
      render(<Input label="Email" />);
      expect(screen.getByLabelText('Email')).toBeInTheDocument();
    });

    it('associates label with input via htmlFor', () => {
      render(<Input label="Name" />);
      const input = screen.getByLabelText('Name');
      expect(input.tagName).toBe('INPUT');
    });

    it('uses provided id for label association', () => {
      render(<Input label="Name" id="my-input" />);
      const input = screen.getByLabelText('Name');
      expect(input).toHaveAttribute('id', 'my-input');
    });

    it('generates an id when none is provided', () => {
      render(<Input label="Field" />);
      const input = screen.getByLabelText('Field');
      expect(input.id).toBeTruthy();
    });
  });

  it('hides the clear sign of the browser only while its own clear button is there', () => {
    const HIDDEN = '[&::-webkit-search-cancel-button]:hidden';
    const { rerender } = render(<Input aria-label="Find" type="search" variant="search" value="kilo" onChange={vi.fn()} onClear={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Clear search' })).toBeInTheDocument();
    expect(screen.getByRole('searchbox')).toHaveClass(HIDDEN);
    rerender(<Input aria-label="Find" type="search" variant="search" value="kilo" onChange={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull();
    expect(screen.getByRole('searchbox')).not.toHaveClass(HIDDEN);
  });

  describe('error state', () => {
    it('displays error message', () => {
      render(<Input label="Email" error="Invalid email" />);
      expect(screen.getByText('Invalid email')).toBeInTheDocument();
    });

    it('sets aria-invalid when error is present', () => {
      render(<Input label="Email" error="Required" />);
      const input = screen.getByLabelText('Email');
      expect(input).toHaveAttribute('aria-invalid', 'true');
    });

    it('sets aria-invalid to false when no error', () => {
      render(<Input label="Email" />);
      const input = screen.getByLabelText('Email');
      expect(input).toHaveAttribute('aria-invalid', 'false');
    });

    it('renders error with role=alert', () => {
      render(<Input label="Email" error="Bad input" />);
      expect(screen.getByRole('alert')).toHaveTextContent('Bad input');
    });

    it('links error to input via aria-describedby', () => {
      render(<Input label="Email" id="em" error="Required" />);
      const input = screen.getByLabelText('Email');
      expect(input).toHaveAttribute('aria-describedby', expect.stringContaining('em-error'));
    });
  });

  describe('controls at the end', () => {
    it('shows the X of a search field only while there is text, and gives the focus back', async () => {
      const user = userEvent.setup();
      const onClear = vi.fn();
      const props = { variant: 'search', 'aria-label': 'Search artists', onChange: () => {}, onClear } as const;
      const { rerender } = render(<Input {...props} value="" />);
      expect(screen.queryByRole('button', { name: 'Clear search' })).not.toBeInTheDocument();
      rerender(<Input {...props} value="rez" />);
      await user.click(screen.getByRole('button', { name: 'Clear search' }));
      expect(onClear).toHaveBeenCalledOnce();
      expect(screen.getByRole('textbox')).toHaveFocus();
    });

    it('keeps the label and the mistake on the input when a button stands inside the field', () => {
      render(<Input label="Invite link" id="inv" error="Paste a link." end={<button type="button">Paste</button>} />);
      const input = screen.getByLabelText('Invite link');
      expect(input).toHaveAttribute('aria-describedby', 'inv-error');
      expect(input.parentElement).toContainElement(screen.getByRole('button', { name: 'Paste' }));
    });
  });

  describe('caller aria-describedby', () => {
    it('merges with the error id instead of replacing it', () => {
      render(<Input label="Email" id="em" error="Required" aria-describedby="rules" />);
      const ids = screen.getByLabelText('Email').getAttribute('aria-describedby')!.split(' ');
      expect(ids).toEqual(['em-error', 'rules']);
    });
  });

  describe('helper text', () => {
    it('displays helper text when no error', () => {
      render(<Input label="Email" helperText="We will never share your email" />);
      expect(screen.getByText('We will never share your email')).toBeInTheDocument();
    });

    it('hides helper text when error is present', () => {
      render(
        <Input label="Email" helperText="Helper" error="Error" />,
      );
      expect(screen.queryByText('Helper')).not.toBeInTheDocument();
      expect(screen.getByText('Error')).toBeInTheDocument();
    });

    it('keeps helper text and its description link under an error with keepHelper', () => {
      render(<Input label="Email" helperText="Helper" error="Error" keepHelper />);
      expect(screen.getByText('Helper')).toBeInTheDocument();
      expect(screen.getByLabelText('Email').getAttribute('aria-describedby')).toContain('-helper');
    });
  });

  describe('password mode', () => {
    it('renders password input when isPassword is true', () => {
      render(<Input label="Password" isPassword />);
      const input = screen.getByLabelText('Password');
      expect(input).toHaveAttribute('type', 'password');
    });

    it('gives the reveal button a pressed state', () => {
      render(<Input label="Password" isPassword />);
      expect(screen.getByRole('button', { name: 'Show password' })).toHaveClass('press-scale');
    });

    it('toggles password visibility', async () => {
      const user = userEvent.setup();
      render(<Input label="Password" isPassword />);

      const input = screen.getByLabelText('Password');
      expect(input).toHaveAttribute('type', 'password');

      const toggle = screen.getByRole('button', { name: 'Show password' });
      await user.click(toggle);
      expect(input).toHaveAttribute('type', 'text');

      const hideToggle = screen.getByRole('button', { name: 'Hide password' });
      await user.click(hideToggle);
      expect(input).toHaveAttribute('type', 'password');
    });

    it('reveals the text when the caller also passes type="password"', async () => {
      const user = userEvent.setup();
      render(<Input label="Password" type="password" isPassword />);
      await user.click(screen.getByRole('button', { name: 'Show password' }));
      expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'text');
    });

    it('uses a changing label without aria-pressed, so a screen reader hears one state', async () => {
      const user = userEvent.setup();
      render(<Input label="Password" isPassword />);

      const toggle = screen.getByRole('button', { name: 'Show password' });
      expect(toggle).not.toHaveAttribute('aria-pressed');

      await user.click(toggle);
      expect(screen.getByRole('button', { name: 'Hide password' })).not.toHaveAttribute('aria-pressed');
    });

    it('pads the right side so typed text stays clear of the reveal button', () => {
      render(<Input label="Password" isPassword />);
      expect(screen.getByLabelText('Password')).toHaveClass('pr-12');
    });

    it('does not show toggle when isPassword is false', () => {
      render(<Input label="Name" />);
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
    });
  });

  describe('user interaction', () => {
    it('calls onChange when user types', async () => {
      const user = userEvent.setup();
      const handleChange = vi.fn();
      render(<Input label="Name" onChange={handleChange} />);

      await user.type(screen.getByLabelText('Name'), 'hello');
      expect(handleChange).toHaveBeenCalledTimes(5);
    });

    it('passes through additional HTML attributes', () => {
      render(<Input label="Email" placeholder="you@example.com" maxLength={50} />);
      const input = screen.getByLabelText('Email');
      expect(input).toHaveAttribute('placeholder', 'you@example.com');
      expect(input).toHaveAttribute('maxLength', '50');
    });

    it('can be disabled', () => {
      render(<Input label="Name" disabled />);
      expect(screen.getByLabelText('Name')).toBeDisabled();
    });
  });

  describe('custom type', () => {
    it('renders email type', () => {
      render(<Input label="Email" type="email" />);
      expect(screen.getByLabelText('Email')).toHaveAttribute('type', 'email');
    });

    it('renders number type', () => {
      render(<Input label="Age" type="number" />);
      expect(screen.getByLabelText('Age')).toHaveAttribute('type', 'number');
    });
  });

  it('applies error styling class when error is present', () => {
    render(<Input label="Email" error="Bad" />);
    const input = screen.getByLabelText('Email');
    expect(input.className).toContain('border-accent-coral');
  });

  it('applies custom className', () => {
    render(<Input label="Name" className="extra-class" />);
    const input = screen.getByLabelText('Name');
    expect(input.className).toContain('extra-class');
  });
});

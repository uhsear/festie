import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Switch from './Switch';

describe('Switch', () => {
  it('exposes role=switch and follows checked', () => {
    const { rerender } = render(<Switch checked={false} onChange={() => {}} label="Thing" />);
    const sw = screen.getByRole('switch', { name: 'Thing' });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    expect(sw.className).toContain('bg-control-track-off');
    rerender(<Switch checked onChange={() => {}} label="Thing" />);
    expect(sw).toHaveAttribute('aria-checked', 'true');
    expect(sw.className).toContain('bg-accent-aqua');
  });

  it('calls onChange with the opposite value', async () => {
    const onChange = vi.fn();
    render(<Switch checked={false} onChange={onChange} label="Thing" />);
    await userEvent.click(screen.getByRole('switch'));
    expect(onChange).toHaveBeenCalledWith(true);
  });
});

describe('Switch with a save that takes time', () => {
  const pendingSave = () => {
    let settle!: () => void;
    const promise = new Promise<void>((resolve) => { settle = resolve; });
    return { onChange: vi.fn(() => promise), settle };
  };

  it('moves at once, ignores taps while it waits, and keeps focus', async () => {
    const { onChange, settle } = pendingSave();
    const { rerender } = render(<Switch checked={false} onChange={onChange} label="Thing" />);
    const sw = screen.getByRole('switch');
    await userEvent.click(sw);
    expect(sw).toHaveAttribute('aria-checked', 'true');
    expect(sw).toHaveAttribute('aria-busy', 'true');
    expect(sw).not.toBeDisabled();
    expect(sw).toHaveFocus();
    await userEvent.click(sw);
    expect(onChange).toHaveBeenCalledOnce();
    rerender(<Switch checked onChange={onChange} label="Thing" />);
    settle();
    await waitFor(() => expect(sw).not.toHaveAttribute('aria-busy'));
    expect(sw).toHaveAttribute('aria-checked', 'true');
  });

  it('slides back when the save settles and the value did not change', async () => {
    const { onChange, settle } = pendingSave();
    render(<Switch checked={false} onChange={onChange} label="Thing" />);
    const sw = screen.getByRole('switch');
    await userEvent.click(sw);
    settle();
    await waitFor(() => expect(sw).toHaveAttribute('aria-checked', 'false'));
  });
});

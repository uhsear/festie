import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Pager from './Pager';

describe('Pager', () => {
  it('names each dot, marks the current one, and goes where it is told', async () => {
    const onGo = vi.fn();
    render(<Pager noun="card" count={3} index={1} onGo={onGo} pageLabel={(i) => `Top stage, card ${i + 1} of 3`} />);
    const dots = screen.getAllByRole('button', { name: /^Top stage/ });
    expect(dots.map((d) => d.getAttribute('aria-current'))).toEqual([null, 'true', null]);
    await userEvent.click(dots[2]!);
    await userEvent.click(dots[1]!);
    await userEvent.click(screen.getByRole('button', { name: 'Previous card' }));
    await userEvent.click(screen.getByRole('button', { name: 'Next card' }));
    expect(onGo.mock.calls).toEqual([[2], [0], [2]]);
  });

  it('keeps the focus on an arrow at the end and ignores it there', async () => {
    const onGo = vi.fn();
    render(<Pager noun="image" count={2} index={1} onGo={onGo} />);
    const next = screen.getByRole('button', { name: 'Next image' });
    expect(next).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(next);
    expect(next).toHaveFocus();
    expect(onGo).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'image 1 of 2' })).toBeInTheDocument();
  });

  it('draws nothing for one page, and words in place of the dots for many', () => {
    const { container, rerender } = render(<Pager noun="card" count={1} index={0} onGo={() => {}} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<Pager noun="card" count={1000} index={11} onGo={() => {}} />);
    expect(screen.getAllByRole('button')).toHaveLength(2);
    expect(screen.getByText('12 of 1000')).toBeInTheDocument();
  });
});

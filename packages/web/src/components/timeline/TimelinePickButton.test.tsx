import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const popPickMock = vi.hoisted(() => vi.fn());
vi.mock('../../lib/flip', () => ({ popPick: popPickMock }));

import TimelinePickButton from './TimelinePickButton';

describe('TimelinePickButton', () => {
  beforeEach(() => popPickMock.mockClear());

  it.each([
    ['pops on a pick', false, 1],
    ['stays still when the pick is cleared', true, 0],
  ])('%s, and calls the caller either way', async (_name, active, pops) => {
    const onClick = vi.fn();
    render(<TimelinePickButton priority="must" active={active} aria-label="Must See: Alpha" onClick={onClick} />);
    await userEvent.click(screen.getByRole('button'));
    expect(popPickMock).toHaveBeenCalledTimes(pops);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('has no hover fill on an active pick, because it would cover the colour of the pick', () => {
    render(<TimelinePickButton priority="maybe" active aria-label="Maybe: Alpha" />);
    expect(screen.getByRole('button').className).not.toContain('hover:bg-');
  });
});

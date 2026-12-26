import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { makeFestivalSet } from '@festie/shared/test-fixtures/festivalSet';
import { timeRowWords } from '@festie/shared/utils/dayRows';
import ProgressLine from './ProgressLine';
import TimeRow from './TimeRow';

const alpha = makeFestivalSet({ artist: 'Alpha', artists: [{ name: 'Alpha' }], startTime: '14:00', endTime: '15:00' });
const words = (locale: string) => timeRowWords(alpha, { stageName: 'Main Stage', locale });

describe('TimeRow', () => {
  it('leads with the start time, in minutes, and says the end in the line', () => {
    render(<TimeRow words={words('en-US')} pick={{ current: null, onPick: vi.fn() }} onOpen={vi.fn()} />);
    expect(screen.getByText('2:00')).toBeInTheDocument();
    expect(screen.getByText('PM')).toBeInTheDocument();
    expect(screen.getByText('Until 3 PM, Main Stage')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Alpha, 2:00 PM to 3:00 PM, Main Stage' })).toBeInTheDocument();
  });

  it('has no second line in the time column on a 24-hour clock', () => {
    render(<TimeRow words={words('de-DE')} pick={{ current: null }} />);
    expect(screen.getByText('14:00')).toBeInTheDocument();
    expect(screen.queryByText(/AM|PM/)).not.toBeInTheDocument();
  });

  it('leaves the start time to a screen reader when no button of the row says it', () => {
    const { rerender } = render(<TimeRow words={words('en-US')} pick={{ current: null }} />);
    expect(screen.getByText('2:00').closest('[aria-hidden]')).toBeNull();
    rerender(<TimeRow words={words('en-US')} pick={{ current: null }} onOpen={vi.fn()} />);
    expect(screen.getByText('2:00').closest('[aria-hidden=true]')).not.toBeNull();
  });

  it('opens the set from the time too, and not from the pick sign', async () => {
    const onOpen = vi.fn();
    render(<TimeRow words={words('en-US')} pick={{ current: 'must', onPick: vi.fn() }} onOpen={onOpen} />);
    await userEvent.click(screen.getByRole('button', { name: 'Alpha, your pick: Must. Change' }));
    expect(onOpen).not.toHaveBeenCalled();
    expect(screen.getByRole('group', { name: 'Pick for Alpha' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Alpha, 2:00 PM/ }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('writes a Must name heavier than the others', () => {
    const { rerender } = render(<TimeRow words={words('en-US')} pick={{ current: 'must' }} />);
    expect(screen.getByText('Alpha')).toHaveClass('font-bold');
    rerender(<TimeRow words={words('en-US')} pick={{ current: 'maybe' }} />);
    expect(screen.getByText('Alpha')).toHaveClass('font-semibold');
  });

  it('shows a pick that is only to read as the sign without its word', () => {
    render(<TimeRow words={words('en-US')} pick={{ current: 'must' }} />);
    expect(screen.getByText('Must')).toHaveClass('sr-only');
  });

  it('gives a meeting point its own sign at the end, and no pick', () => {
    render(
      <TimeRow words={words('en-US')} onOpen={vi.fn()} end={<svg data-testid="flag" />}>
        jordan and sam
      </TimeRow>,
    );
    expect(screen.getByTestId('flag')).toBeInTheDocument();
    expect(screen.getByText('jordan and sam')).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });
});

describe('ProgressLine', () => {
  it('says how far, and stays inside its ends', () => {
    const { rerender } = render(<ProgressLine value={3} max={12} label="Sets rated" />);
    const bar = screen.getByRole('progressbar', { name: 'Sets rated' });
    expect(bar).toHaveAttribute('aria-valuetext', '3 of 12');
    expect(bar.firstElementChild).toHaveStyle({ width: '25%' });
    rerender(<ProgressLine value={0} max={0} label="Sets rated" />);
    expect(bar.firstElementChild).toHaveStyle({ width: '0%' });
    rerender(<ProgressLine value={13} max={12} label="Sets rated" />);
    expect(bar.firstElementChild).toHaveStyle({ width: '100%' });
  });
});

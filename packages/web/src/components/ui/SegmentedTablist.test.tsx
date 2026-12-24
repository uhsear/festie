import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import SegmentedTablist from './SegmentedTablist';

const select = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/useHaptics', () => ({ useHaptics: () => ({ select }) }));

const options = [
  { value: 'a', label: 'One' },
  { value: 'b', label: 'Two' },
] as const;

describe('SegmentedTablist ids', () => {
  it('gives each tab an id the panel can name in aria-labelledby', () => {
    render(<SegmentedTablist label="Test" panelId="p" options={options} value="a" onChange={() => {}} />);
    expect(screen.getAllByRole('tab').map((t) => t.id)).toEqual(['p-tab-a', 'p-tab-b']);
  });
});

describe('SegmentedTablist radius', () => {
  it('draws the strip at rounded-xl and every tab at rounded-lg, the strip radius minus its p-1 padding', () => {
    render(<SegmentedTablist label="Test" panelId="p" options={options} value="a" onChange={() => {}} />);
    const strip = screen.getByRole('tablist');
    expect(strip.className).toContain('rounded-xl');
    expect(strip.className).toContain('p-1');
    for (const tab of screen.getAllByRole('tab')) expect(tab.className).toContain('rounded-lg');
  });

  it('keeps the radius when a caller passes layout classes only', () => {
    render(
      <SegmentedTablist
        label="Test"
        panelId="p"
        options={options}
        value="b"
        onChange={() => {}}
        tone="solid"
        className="grid grid-cols-2 gap-1 bg-bg-card"
        tabClassName="min-h-[40px] text-sm"
      />,
    );
    expect(screen.getByRole('tablist').className).toContain('rounded-xl');
    expect(screen.getByRole('tab', { name: 'Two' }).className).toContain('rounded-lg');
  });
});

describe('SegmentedTablist answer', () => {
  it('buzzes for a new tab only, and marks the selected tab for the sliding mark', () => {
    const onChange = vi.fn();
    render(<SegmentedTablist label="Test" panelId="p" options={options} value="a" onChange={onChange} />);
    const [one, two] = screen.getAllByRole('tab');
    expect(one).toHaveAttribute('data-glide-on');
    expect(two).not.toHaveAttribute('data-glide-on');
    expect(two).toHaveClass('press-scale', 'transition-[scale]', 'motion-reduce:!transition-none');
    fireEvent.click(one!);
    expect(select).not.toHaveBeenCalled();
    fireEvent.click(two!);
    expect(select).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith('b');
  });
});

import { afterEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import SegmentedTablist from './SegmentedTablist';

const select = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/useHaptics', () => ({ useHaptics: () => ({ select }) }));

const options = [
  { value: 'a', label: 'One' },
  { value: 'b', label: 'Two' },
] as const;

afterEach(() => vi.restoreAllMocks());

describe('SegmentedTablist ids', () => {
  it('gives each tab an id the panel can name in aria-labelledby', () => {
    render(<SegmentedTablist label="Test" panelId="p" options={options} value="a" onChange={() => {}} />);
    expect(screen.getAllByRole('tab').map((t) => t.id)).toEqual(['p-tab-a', 'p-tab-b']);
  });
});

describe('SegmentedTablist radius', () => {
  it('draws the strip and every tab as a pill, with no padding between them', () => {
    render(<SegmentedTablist label="Test" panelId="p" options={options} value="a" onChange={() => {}} />);
    const strip = screen.getByRole('tablist');
    expect(strip).toHaveClass('rounded-full', 'ring-border-edge');
    expect(strip.className).not.toMatch(/(^|\s)p-\d/);
    for (const tab of screen.getAllByRole('tab')) expect(tab).toHaveClass('rounded-full');
    expect(screen.getByRole('tab', { name: 'One' })).toHaveClass('bg-bg-chosen', 'text-text-chosen');
    expect(screen.getByRole('tab', { name: 'Two' })).not.toHaveClass('bg-bg-chosen');
  });

  it('keeps the pill, the size and the 44px height when a caller passes its own classes', () => {
    render(
      <SegmentedTablist
        label="Test"
        panelId="p"
        options={options}
        value="b"
        onChange={() => {}}
        className="grid grid-cols-2 gap-1 bg-bg-card"
        tabClassName="min-h-[40px] text-xs rounded-md"
      />,
    );
    expect(screen.getByRole('tablist')).toHaveClass('rounded-full', 'grid', 'bg-bg-card');
    const two = screen.getByRole('tab', { name: 'Two' });
    expect(two).toHaveClass('rounded-full', 'min-h-11', 'text-sm');
    expect(two).not.toHaveClass('rounded-md');
  });
});

describe('SegmentedTablist wrap', () => {
  const sizes = (track: number, word: number) => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(track);
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(word);
  };
  const setup = () => render(<SegmentedTablist wrap label="Test" panelId="p" options={options} value="a" onChange={() => {}} />);

  it('keeps one track while two words have 8px between them', () => {
    sizes(200, 92);
    setup();
    expect(screen.getByRole('tablist')).toHaveClass('ring-border-edge');
    expect(screen.getByRole('tablist')).not.toHaveClass('flex-wrap');
  });

  it('becomes chips that wrap when the words come closer, and stays a tab list', () => {
    sizes(199, 92);
    setup();
    const list = screen.getByRole('tablist');
    expect(list).toHaveClass('flex-wrap');
    expect(list).not.toHaveClass('ring-border-edge');
    expect(list.querySelector('.glide-thumb')).toBeNull();
    const [one, two] = screen.getAllByRole('tab');
    expect(one).toHaveClass('border-accent-aqua', 'bg-bg-chosen');
    expect(one).toHaveAttribute('aria-selected', 'true');
    // The glide rule clears the fill and the line of a marked part, and here no thumb brings them back.
    expect(one).not.toHaveAttribute('data-glide-on');
    expect(two).toHaveClass('border-border-edge');
    expect(two).toHaveAttribute('tabindex', '-1');
  });
});

describe('SegmentedTablist slide', () => {
  it('brings the chosen part into view inside its own track', () => {
    const scrollBy = vi.fn();
    Element.prototype.scrollBy = scrollBy;
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(100);
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(300);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return this.getAttribute('aria-selected') === 'true' ? new DOMRect(200, 0, 80, 44) : new DOMRect(0, 0, 100, 44);
    });
    render(<SegmentedTablist slide label="Test" panelId="p" options={options} value="b" onChange={() => {}} />);
    expect(scrollBy).toHaveBeenCalledWith({ left: 212 });
  });

  it('draws the focus ring inside the part, where the scrolling track does not cut it', () => {
    render(<SegmentedTablist slide label="Test" panelId="p" options={options} value="a" onChange={() => {}} />);
    for (const tab of screen.getAllByRole('tab')) {
      expect(tab).toHaveClass('focus-visible:-outline-offset-2');
      expect(tab).not.toHaveClass('focus-visible:outline-offset-2');
    }
  });
});

describe('SegmentedTablist with no answer', () => {
  it('chooses no part, and the first one is still a tab stop', () => {
    render(<SegmentedTablist label="Test" panelId="p" options={options} value={null} onChange={() => {}} />);
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.getAttribute('aria-selected'))).toEqual(['false', 'false']);
    expect(tabs.map((t) => t.tabIndex)).toEqual([0, -1]);
    expect(screen.getByRole('tablist')).not.toHaveAttribute('data-glide-ready');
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

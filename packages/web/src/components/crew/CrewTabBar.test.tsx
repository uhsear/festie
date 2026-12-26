import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import CrewTabBar from './CrewTabBar';

const select = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/useHaptics', () => ({ useHaptics: () => ({ select }) }));

describe('CrewTabBar', () => {
  it('renders Find, Members, Plan, Money in order', () => {
    render(<CrewTabBar activeTab="find" onTabChange={() => {}} />);
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Find', 'Members', 'Plan', 'Money']);
    expect(screen.getByRole('tab', { name: 'Find' })).toHaveAttribute('aria-selected', 'true');
  });

  it('renders a count badge on plan', () => {
    render(<CrewTabBar activeTab="find" onTabChange={() => {}} badges={{ plan: 3 }} />);
    expect(screen.getByRole('tab', { name: /Plan/ })).toHaveTextContent('3');
  });

  it('puts the open count and balance cue in the tab name', () => {
    render(<CrewTabBar activeTab="find" onTabChange={() => {}} badges={{ plan: 3, money: true }} />);
    expect(screen.getByRole('tab', { name: 'Plan, 3 open' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Money, needs attention' })).toBeInTheDocument();
  });

  it('calls onTabChange with money', async () => {
    const onTabChange = vi.fn();
    render(<CrewTabBar activeTab="find" onTabChange={onTabChange} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Money' }));
    await waitFor(() => expect(onTabChange).toHaveBeenCalledWith('money'));
  });

  it('lights the pressed tab at once, with no colour fade, and tells screen readers when the tab opens', () => {
    render(<CrewTabBar activeTab="find" onTabChange={() => {}} />);
    const money = screen.getByRole('tab', { name: 'Money' });
    fireEvent.click(money);
    expect(money).toHaveClass('text-accent-aqua', 'transition-[scale]', 'motion-reduce:!transition-none');
    expect(money).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tab', { name: 'Find' })).not.toHaveClass('text-accent-aqua');
  });

  it('buzzes once for a new tab, also when it is pressed again before it opens, and moves the mark at once', () => {
    select.mockClear();
    render(<CrewTabBar activeTab="find" onTabChange={() => {}} />);
    const find = screen.getByRole('tab', { name: 'Find' });
    const money = screen.getByRole('tab', { name: 'Money' });
    expect(find).toHaveAttribute('data-glide-on');
    fireEvent.click(find);
    expect(select).not.toHaveBeenCalled();
    fireEvent.click(money);
    expect(money).toHaveAttribute('data-glide-on');
    expect(find).not.toHaveAttribute('data-glide-on');
    fireEvent.click(money);
    expect(select).toHaveBeenCalledTimes(1);
  });
});

describe('CrewTabBar layout', () => {
  it('spans the page gutter as four equal columns, so no tab hides at a narrow width', () => {
    render(<CrewTabBar activeTab="find" onTabChange={() => {}} />);
    const list = screen.getByRole('tablist');
    expect(list).toHaveClass('grid', 'grid-cols-4', 'w-full');
    expect(list.className).not.toMatch(/\bpx-\d/);
  });

  it('drops to two columns, and hides the icons, at breakpoints that follow the text size', () => {
    render(<CrewTabBar activeTab="find" onTabChange={() => {}} />);
    // The steps read the width of the bar in rem of the page. The layout itself is measured in accessibility.spec.ts.
    expect(screen.getByRole('tablist').parentElement).toHaveClass('@container');
    expect(screen.getByRole('tablist')).toHaveClass('@max-[15.5rem]:grid-cols-2');
    for (const tab of screen.getAllByRole('tab')) expect(tab.querySelector('svg')).toHaveClass('@max-[20.4rem]:hidden');
  });

  it('keeps every tab at the 44px touch height', () => {
    render(<CrewTabBar activeTab="find" onTabChange={() => {}} />);
    for (const tab of screen.getAllByRole('tab')) expect(tab).toHaveClass('min-h-11');
  });
});

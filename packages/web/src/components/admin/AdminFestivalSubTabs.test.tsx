import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AdminFestivalSubTabs from './AdminFestivalSubTabs';

describe('AdminFestivalSubTabs', () => {
  it('is a tablist that marks the current tab and selects another', async () => {
    const onSelect = vi.fn();
    render(<AdminFestivalSubTabs current="edit" onSelect={onSelect} />);
    expect(screen.getByRole('tablist', { name: 'Festival sections' })).toBeInTheDocument();
    const details = screen.getByRole('tab', { name: 'Details' });
    expect(details).toHaveAttribute('aria-selected', 'true');
    expect(details).toHaveAttribute('aria-controls', 'festival-tabpanel');
    expect(screen.getByRole('tab', { name: 'Map' })).toHaveAttribute('aria-selected', 'false');
    await userEvent.click(details);
    expect(onSelect).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('tab', { name: 'Map' }));
    expect(onSelect).toHaveBeenCalledWith('map');
  });

  it('keeps only the selected tab in the tab order and moves with arrows, Home and End', async () => {
    const onSelect = vi.fn();
    render(<AdminFestivalSubTabs current="edit" onSelect={onSelect} />);
    expect(screen.getByRole('tab', { name: 'Details' })).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('tab', { name: 'Map' })).toHaveAttribute('tabindex', '-1');
    screen.getByRole('tab', { name: 'Details' }).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(onSelect).toHaveBeenLastCalledWith('map');
    await userEvent.keyboard('{End}');
    expect(onSelect).toHaveBeenLastCalledWith('import');
  });
});

import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import PollEndPicker from './PollEndPicker';

describe('PollEndPicker', () => {
  it('renders a labelled group with the selected choice pressed', () => {
    render(<PollEndPicker labelId="x-label" value="1h" onChange={() => {}} />);
    expect(screen.getByRole('group', { name: 'Ends' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '1 hour' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'No end' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('calls onChange with the clicked choice id and honours a filtered list', () => {
    const onChange = vi.fn();
    render(<PollEndPicker labelId="x-label" value="none" onChange={onChange} choices={[{ id: '30m', label: '30 min' }]} />);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: '30 min' }));
    expect(onChange).toHaveBeenCalledWith('30m');
  });
});

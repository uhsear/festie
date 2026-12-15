import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import SelectionBar from './SelectionBar';

describe('SelectionBar', () => {
  it('announces the count as it changes', () => {
    render(<SelectionBar count={3} actionLabel="Archive" onAction={() => {}} onClear={() => {}} />);
    expect(screen.getByText('3 selected')).toHaveAttribute('aria-live', 'polite');
  });

  it('renders nothing when nothing is selected', () => {
    const { container } = render(<SelectionBar count={0} actionLabel="Archive" onAction={() => {}} onClear={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });
});

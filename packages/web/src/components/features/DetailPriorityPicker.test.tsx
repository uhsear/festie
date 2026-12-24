import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
const mockUsePickSync = vi.fn();
const readOnly = vi.hoisted(() => ({ value: false }));
vi.mock('@festie/shared/hooks', () => ({
  usePickSync: (id: string) => mockUsePickSync(id),
  useFestivalReadOnly: () => readOnly.value,
}));
const popPickMock = vi.hoisted(() => vi.fn());
vi.mock('../../lib/flip', () => ({ popPick: popPickMock }));

import DetailPriorityPicker from './DetailPriorityPicker';

describe('DetailPriorityPicker', () => {
  const defaultProps = {
    setId: 'set-1',
    myPick: null as null,
    priorityBusy: null as null,
    onPriorityClick: vi.fn().mockResolvedValue(undefined),
  };

  beforeEach(() => {
    readOnly.value = false;
    popPickMock.mockClear();
    mockUsePickSync.mockReturnValue({ sync: undefined, retry: vi.fn() });
  });

  it('shows the pending clock for saving and queued', () => {
    for (const state of ['saving', 'queued']) {
      mockUsePickSync.mockReturnValue({ sync: { state, priority: 'must' }, retry: vi.fn() });
      const { container, unmount } = render(<DetailPriorityPicker {...defaultProps} myPick="must" />);
      expect(container.querySelector('svg.lucide-clock')).toBeInTheDocument();
      unmount();
    }
  });

  it('shows only the chosen pick as a label on an archived festival', () => {
    readOnly.value = true;
    render(<DetailPriorityPicker {...defaultProps} myPick="must" />);
    expect(screen.getByText('Must See')).toBeInTheDocument();
    expect(screen.queryByText('Want to See')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('renders nothing on an archived festival with no pick', () => {
    readOnly.value = true;
    const { container } = render(<DetailPriorityPicker {...defaultProps} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows no clock when nothing is pending', () => {
    const { container } = render(<DetailPriorityPicker {...defaultProps} myPick="must" />);
    expect(container.querySelector('svg.lucide-clock')).not.toBeInTheDocument();
  });

  it('marks a failed pick red, not amber', () => {
    mockUsePickSync.mockReturnValue({ sync: { state: 'failed', priority: 'must' }, retry: vi.fn() });
    render(<DetailPriorityPicker {...defaultProps} myPick="must" />);
    expect(screen.getByText(/Pick not saved\./)).toHaveClass('text-text-danger');
  });

  it('shows Retry for a failed pick and calls retry', async () => {
    const retry = vi.fn();
    mockUsePickSync.mockReturnValue({ sync: { state: 'failed', priority: 'must' }, retry });
    render(<DetailPriorityPicker {...defaultProps} />);
    expect(screen.getByText(/Pick not saved\./)).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it('adds no bottom margin of its own, so the gap to a clash card below is the section spacing alone', () => {
    render(<DetailPriorityPicker {...defaultProps} myPick="must" />);
    const root = screen.getByTestId('pick-controls');
    expect(root.className).not.toContain('mb-');
  });

  it('renders three priority options and no Clear', () => {
    render(<DetailPriorityPicker {...defaultProps} />);
    expect(screen.getByLabelText('Must See')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByLabelText('Want to See')).toBeInTheDocument();
    expect(screen.getByLabelText('Maybe')).toBeInTheDocument();
    expect(screen.queryByLabelText('Clear')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove pick' })).not.toBeInTheDocument();
  });

  it('marks active priority as pressed', () => {
    render(<DetailPriorityPicker {...defaultProps} myPick="must" />);
    expect(screen.getByLabelText('Must See')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('Want to See')).toHaveAttribute('aria-pressed', 'false');
  });

  it('calls onPriorityClick with priority value on click', async () => {
    const user = userEvent.setup();
    const onPriorityClick = vi.fn().mockResolvedValue(undefined);
    render(<DetailPriorityPicker {...defaultProps} onPriorityClick={onPriorityClick} />);
    await user.click(screen.getByLabelText('Must See'));
    expect(onPriorityClick).toHaveBeenCalledWith('must');
  });

  it('clears the pick when the active option is clicked', async () => {
    const user = userEvent.setup();
    const onPriorityClick = vi.fn().mockResolvedValue(undefined);
    render(<DetailPriorityPicker {...defaultProps} myPick="must" onPriorityClick={onPriorityClick} />);
    await user.click(screen.getByLabelText('Must See'));
    expect(onPriorityClick).toHaveBeenCalledWith(null);
  });

  it('pops the pressed option on a pick, and stays still when a pick is cleared', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<DetailPriorityPicker {...defaultProps} />);
    const must = screen.getByLabelText('Must See');
    await user.click(must);
    expect(popPickMock.mock.calls).toEqual([[must]]);
    rerender(<DetailPriorityPicker {...defaultProps} myPick="must" />);
    await user.click(must);
    expect(popPickMock).toHaveBeenCalledOnce();
  });

  it('groups the pick buttons under Your pick', () => {
    render(<DetailPriorityPicker {...defaultProps} />);
    expect(screen.getByRole('group', { name: 'Your pick' })).toBeInTheDocument();
  });

  it('shows Remove pick only with a pick and clears on click', async () => {
    const user = userEvent.setup();
    const onPriorityClick = vi.fn().mockResolvedValue(undefined);
    render(<DetailPriorityPicker {...defaultProps} myPick="maybe" onPriorityClick={onPriorityClick} />);
    await user.click(screen.getByRole('button', { name: 'Remove pick' }));
    expect(onPriorityClick).toHaveBeenCalledWith(null);
  });

  it('disables all buttons when any priority is busy', () => {
    render(<DetailPriorityPicker {...defaultProps} priorityBusy="must" />);
    const buttons = screen.getAllByRole('button');
    buttons.forEach((btn) => expect(btn).toBeDisabled());
  });

  it('keeps only the chosen chip enabled-looking while its pick saves, and ignores a click on it', async () => {
    const onPriorityClick = vi.fn().mockResolvedValue(undefined);
    render(<DetailPriorityPicker {...defaultProps} myPick="must" priorityBusy="must" onPriorityClick={onPriorityClick} />);
    const must = screen.getByLabelText('Must See');
    expect(must).toHaveAttribute('aria-disabled', 'true');
    expect(must).not.toBeDisabled();
    for (const name of ['Want to See', 'Maybe', 'Remove pick']) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
    }
    await userEvent.setup().click(must);
    expect(onPriorityClick).not.toHaveBeenCalled();
  });

  it('sets aria-busy on the busy option', () => {
    render(<DetailPriorityPicker {...defaultProps} priorityBusy="must" />);
    expect(screen.getByLabelText('Must See')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByLabelText('Want to See')).toHaveAttribute('aria-busy', 'false');
  });

  it('renders a Lucide icon for each priority', () => {
    render(<DetailPriorityPicker {...defaultProps} />);
    // Icons are now Lucide SVGs (Star/Heart/Circle), not Unicode glyphs.
    for (const label of ['Must See', 'Want to See', 'Maybe']) {
      expect(screen.getByLabelText(label).querySelector('svg')).toBeInTheDocument();
    }
  });

  it('fills only the mark of the chosen option', () => {
    render(<DetailPriorityPicker {...defaultProps} myPick="want-to-see" />);
    const fill = (label: string) => screen.getByLabelText(label).querySelector('svg')?.getAttribute('fill');
    expect(fill('Want to See')).toBe('currentColor');
    expect(fill('Must See')).toBe('none');
    expect(fill('Maybe')).toBe('none');
  });

  it('shows the short label visibly and keeps the long label for screen readers', () => {
    render(<DetailPriorityPicker {...defaultProps} />);
    const must = screen.getByLabelText('Must See');
    expect(must).toHaveTextContent('Must');
    expect(must).not.toHaveTextContent('Must See');
  });

  it('adds active styling when priority is selected', () => {
    render(<DetailPriorityPicker {...defaultProps} myPick="want-to-see" />);
    const btn = screen.getByLabelText('Want to See');
    expect(btn.className).toContain('border-priority-want');
  });

  it('draws an active Must as a coral outline with a coral glyph, not a coral fill', () => {
    render(<DetailPriorityPicker {...defaultProps} myPick="must" />);
    const btn = screen.getByLabelText('Must See');
    expect(btn.className).toContain('border-priority-must');
    expect(btn.className).not.toContain('bg-accent-coral');
    expect(btn.className).not.toContain('text-text-on-accent');
    expect(btn.querySelector('svg')?.getAttribute('class')).toContain('text-priority-must');
  });

  it('does not add active styling when priority is not selected', () => {
    render(<DetailPriorityPicker {...defaultProps} myPick="must" />);
    const btn = screen.getByLabelText('Maybe');
    expect(btn.className).not.toContain('border-priority-maybe');
  });
});

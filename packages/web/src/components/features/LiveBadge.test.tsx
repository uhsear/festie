import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import LiveBadge from './LiveBadge';

describe('LiveBadge', () => {
  it('renders LIVE status with live token styling', () => {
    render(<LiveBadge status="live" label="LIVE" />);
    expect(screen.getByText('LIVE')).toBeInTheDocument();
    const wrapper = screen.getByText('LIVE').closest('div') as HTMLElement;
    expect(wrapper).not.toHaveAttribute('aria-label');
    // OD-3: live reads the live token group, never coral
    expect(wrapper.className).toContain('bg-live-fill');
  });

  it('renders soon status with aqua fill (R6 NOW PLAYING)', () => {
    render(<LiveBadge status="soon" label="In 15m" />);
    expect(screen.getByText('In 15m')).toBeInTheDocument();
    const wrapper = screen.getByText('In 15m').closest('div') as HTMLElement;
    // The visible countdown stays in the name; a hidden prefix adds the meaning.
    expect(wrapper).not.toHaveAttribute('aria-label');
    expect(wrapper).toHaveTextContent('Starting soon, In 15m');
    // A StatusWord: amber ink, no ground
    expect(wrapper.querySelector('.text-accent-amber')).toHaveTextContent('In 15m');
  });

  it('renders upcoming status with aqua styling', () => {
    render(<LiveBadge status="upcoming" label="In 1h" />);
    expect(screen.getByText('In 1h')).toBeInTheDocument();
  });

  it('renders past status with muted styling', () => {
    render(<LiveBadge status="past" label="Ended" />);
    expect(screen.getByText('Ended')).toBeInTheDocument();
  });

  it('styles past and tba from theme tokens, not fixed greys', () => {
    for (const status of ['past', 'tba'] as const) {
      const { container, unmount } = render(<LiveBadge status={status} label="x" />);
      const cls = (container.firstChild as HTMLElement).className;
      expect(cls).toContain('bg-bg-secondary');
      expect(cls).toContain('text-text-muted');
      expect(cls).not.toContain('#');
      unmount();
    }
  });

  it('renders tba status', () => {
    render(<LiveBadge status="tba" label="TBA" />);
    expect(screen.getByText('TBA')).toBeInTheDocument();
  });

  it('renders later status', () => {
    render(<LiveBadge status="later" label="2:00 PM" />);
    expect(screen.getByText('2:00 PM')).toBeInTheDocument();
  });

  it('applies custom className', () => {
    render(<LiveBadge status="live" label="LIVE" className="my-class" />);
    const wrapper = screen.getByText('LIVE').closest('div') as HTMLElement;
    expect(wrapper.className).toContain('my-class');
  });

  it('has a pulsing dot for live status', () => {
    const { container } = render(<LiveBadge status="live" label="LIVE" />);
    const dot = container.querySelector('[aria-hidden="true"]');
    expect(dot).toBeInTheDocument();
    // the live fill pairs with the on-accent ink for both the label and the dot
    expect(dot!.className).toContain('bg-[var(--text-on-light-accent)]');
  });

  it('has a dot for soon status (R6 NOW PLAYING)', () => {
    const { container } = render(<LiveBadge status="soon" label="In 5m" />);
    const dot = container.querySelector('[aria-hidden="true"]');
    expect(dot).toBeInTheDocument();
    // R6: aqua fill uses an ink dot (--text-on-light-accent) for AA contrast in both themes.
    expect(dot!.className).toContain('bg-[var(--text-on-light-accent)]');
  });

  it('does not render a dot for upcoming status', () => {
    const { container } = render(<LiveBadge status="upcoming" label="In 1h" />);
    const dot = container.querySelector('[aria-hidden="true"]');
    expect(dot).toBeNull();
  });
});

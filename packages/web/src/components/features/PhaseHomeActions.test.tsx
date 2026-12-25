import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const navigate = vi.fn();
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }));

import PhaseHomeActions from './PhaseHomeActions';

describe('PhaseHomeActions', () => {
  it('renders a link as a button that navigates', async () => {
    render(
      <PhaseHomeActions
        actions={[{ key: 'wrap', kind: 'link', label: 'See your Festival Wrap', a11y: 'Open your Festival Wrap' }]}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Open your Festival Wrap' }));
    expect(navigate).toHaveBeenCalledWith({ to: '/wrap' });
  });

  it('opens the crew money tab from Settle up', async () => {
    render(<PhaseHomeActions actions={[{ key: 'settle', kind: 'link', label: 'Settle up', a11y: 'Settle up with your crew' }]} />);
    await userEvent.click(screen.getByRole('button', { name: 'Settle up with your crew' }));
    expect(navigate).toHaveBeenLastCalledWith({ to: '/crew', search: { tab: 'money' } });
  });

  it('renders a hint as text with no button', () => {
    render(
      <PhaseHomeActions
        actions={[
          { key: 'first-pick', kind: 'hint', label: 'Pick your first sets below', a11y: 'Pick your first sets below' },
        ]}
      />,
    );
    expect(screen.getByText('Pick your first sets below')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('puts a trailing chip in the same row as the shortcuts, before the dismiss button', () => {
    const actions = [{ key: 'crew', kind: 'link', label: 'Invite your crew', a11y: 'Open crew' }] as const;
    render(<PhaseHomeActions actions={[...actions]} onDismiss={() => {}} trailing={<button type="button">Download for offline</button>} />);
    const row = screen.getByRole('region', { name: 'Next steps' });
    // The close button sits beside the scrolling row, so a narrow screen never scrolls it away.
    expect(screen.getByRole('group', { name: 'Shortcuts' })).not.toContainElement(screen.getByRole('button', { name: 'Hide these shortcuts' }));
    const buttons = [...row.querySelectorAll('button')].map((b) => b.textContent || b.getAttribute('aria-label'));
    expect(buttons).toEqual(['Invite your crew', 'Download for offline', 'Hide these shortcuts']);
  });

  it('renders a dismiss button only when onDismiss is given', () => {
    const onDismiss = vi.fn();
    const actions = [{ key: 'crew', kind: 'link', label: 'Invite your crew', a11y: 'Open crew' }] as const;
    const { rerender } = render(<PhaseHomeActions actions={[...actions]} />);
    expect(screen.queryByRole('button', { name: 'Hide these shortcuts' })).toBeNull();
    rerender(<PhaseHomeActions actions={[...actions]} onDismiss={onDismiss} />);
    screen.getByRole('button', { name: 'Hide these shortcuts' }).click();
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

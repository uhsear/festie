import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useFestivalStore } from '@festie/shared/stores/festivalStore';
import DetailCrewSection from './DetailCrewSection';

describe('DetailCrewSection', () => {
  it('collapses a long crew list behind Show all', async () => {
    const others = Array.from({ length: 12 }, (_, i) => ({ profileId: `p${i}`, name: `Friend ${i}`, priority: 'must' }));
    render(<DetailCrewSection title="Who's Going (12)" others={others}total={0} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(8);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Show all 12' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(12);
  });

  it('closes the empty state with a sentence under the heading', () => {
    render(<DetailCrewSection title="Nobody else going yet" others={[]}total={0} />);
    expect(screen.getByText('When friends pick this set, they show up here.')).toBeInTheDocument();
  });

  it('promises no later friends once the festival is over', () => {
    useFestivalStore.setState({
      currentFestival: { id: 'f1', timeZone: 'UTC' } as never,
      days: [{ id: 'd0', festivalId: 'f1', date: '2020-06-10' }] as never,
    });
    try {
      render(<DetailCrewSection title="Nobody else picked this" others={[]} total={0} />);
      expect(screen.queryByText(/show up here/)).not.toBeInTheDocument();
    } finally {
      useFestivalStore.setState({ currentFestival: null, days: [] });
    }
  });

  it('explains an anonymous count instead of promising friends will show up', () => {
    render(<DetailCrewSection title="12 going" others={[]}total={12} />);
    expect(screen.getByText('Join a crew to see who.')).toBeInTheDocument();
    expect(screen.queryByText(/show up here/)).not.toBeInTheDocument();
  });

  it('exposes the title as a heading', () => {
    render(
      <DetailCrewSection
        title="Who's Going (1)"
        others={[{ profileId: 'p1', name: 'Alex', priority: 'must' }]}
        total={1}
      />,
    );
    expect(screen.getByRole('heading', { level: 2, name: "Who's Going (1)" })).toBeInTheDocument();
  });

  it('shows no empty line once someone is going', () => {
    render(
      <DetailCrewSection
        title="Who's Going (1)"
        others={[{ profileId: 'p1', name: 'Alex', priority: 'must' }]}
        total={1}
      />,
    );
    expect(screen.queryByText(/show up here/)).not.toBeInTheDocument();
    expect(screen.getByText('Alex')).toBeInTheDocument();
  });

  const others = [
    { profileId: 'p1', name: 'Alex', priority: 'must' },
    { profileId: 'p2', name: 'Ana', priority: 'maybe' },
  ];

  it('hides the letters of a face from screen readers, which read the name beside it', () => {
    render(<DetailCrewSection title="Who" others={others} total={2} />);
    for (const letter of screen.getAllByText('A')) expect(letter).toHaveAttribute('aria-hidden', 'true');
  });

  it('shows no picks button without the props', () => {
    render(<DetailCrewSection title="Who" others={others}total={0} />);
    expect(screen.queryByRole('button', { name: /See picks/ })).not.toBeInTheDocument();
  });

  it('shows the picks button only where canViewAs allows and passes the profile id', async () => {
    const user = userEvent.setup();
    const onViewAs = vi.fn();
    render(
      <DetailCrewSection
        title="Who"
        others={others}
        total={2}
        canViewAs={(id) => id === 'p2'}
        onViewAs={onViewAs}
      />,
    );
    expect(screen.queryByRole('button', { name: 'See picks by Alex' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'See picks by Ana' }));
    expect(onViewAs).toHaveBeenCalledWith('p2');
  });

  it('names each person once: the avatar image is decorative', () => {
    const { container } = render(
      <DetailCrewSection
        title="Who"
        others={[{ profileId: 'p1', name: 'Alex', avatarUrl: 'https://example.com/a.png', priority: 'must' }]}
        total={1}
      />,
    );
    expect(container.querySelector('img')).toHaveAttribute('alt', '');
    expect(container.querySelector('[title]')).toBeNull();
  });
});

import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DetailCrewSection from './DetailCrewSection';

describe('DetailCrewSection', () => {
  it('collapses a long crew list behind Show all', async () => {
    const others = Array.from({ length: 12 }, (_, i) => ({ profileId: `p${i}`, name: `Friend ${i}`, priority: 'must' }));
    render(<DetailCrewSection title="Who's Going (12)" others={others} crewNotes={[]} total={0} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(8);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Show all 12' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(12);
  });

  it('closes the empty state with a sentence under the heading', () => {
    render(<DetailCrewSection title="Nobody else going yet" others={[]} crewNotes={[]} total={0} />);
    expect(screen.getByText('When friends pick this set, they show up here.')).toBeInTheDocument();
  });

  it('explains an anonymous count instead of promising friends will show up', () => {
    render(<DetailCrewSection title="12 going" others={[]} crewNotes={[]} total={12} />);
    expect(screen.getByText('Join a crew to see who.')).toBeInTheDocument();
    expect(screen.queryByText(/show up here/)).not.toBeInTheDocument();
  });

  it('exposes the title and Crew notes as headings', () => {
    render(
      <DetailCrewSection
        title="Who's Going (1)"
        others={[{ profileId: 'p1', name: 'Alex', priority: 'must' }]}
        crewNotes={[{ profileId: 'p9', name: 'Ana', note: 'Rail' }]}
        total={1}
      />,
    );
    expect(screen.getByRole('heading', { level: 2, name: "Who's Going (1)" })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Crew notes' })).toBeInTheDocument();
  });

  it('lists two crew notes that share an author name', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <DetailCrewSection
        title="Who"
        others={[]}
        crewNotes={[
          { profileId: 'p8', name: 'Crew member', note: 'Rail left' },
          { profileId: 'p9', name: 'Crew member', note: 'Bar right' },
        ]}
        total={0}
      />,
    );
    expect(screen.getByText('Rail left')).toBeInTheDocument();
    expect(screen.getByText('Bar right')).toBeInTheDocument();
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it('shows no empty line once someone is going', () => {
    render(
      <DetailCrewSection
        title="Who's Going (1)"
        others={[{ profileId: 'p1', name: 'Alex', priority: 'must' }]}
        crewNotes={[]}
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

  it('shows no View as button without the props', () => {
    render(<DetailCrewSection title="Who" others={others} crewNotes={[]} total={0} />);
    expect(screen.queryByRole('button', { name: /View as/ })).not.toBeInTheDocument();
  });

  it('shows View as only where canViewAs allows and passes the profile id', async () => {
    const user = userEvent.setup();
    const onViewAs = vi.fn();
    render(
      <DetailCrewSection
        title="Who"
        others={others}
        crewNotes={[]}
        total={2}
        canViewAs={(id) => id === 'p2'}
        onViewAs={onViewAs}
      />,
    );
    expect(screen.queryByRole('button', { name: 'View as Alex' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'View as Ana' }));
    expect(onViewAs).toHaveBeenCalledWith('p2');
  });

  it('names each person once: the avatar image is decorative', () => {
    const { container } = render(
      <DetailCrewSection
        title="Who"
        others={[{ profileId: 'p1', name: 'Alex', avatarUrl: 'https://example.com/a.png', priority: 'must' }]}
        crewNotes={[]}
        total={1}
      />,
    );
    expect(container.querySelector('img')).toHaveAttribute('alt', '');
    expect(container.querySelector('[title]')).toBeNull();
  });
});

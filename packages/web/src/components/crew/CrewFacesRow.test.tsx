import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

const faces: unknown[] = [];
const crew = { crewMembers: [] as unknown[], activeCrew: null as { members: unknown[] } | null };
vi.mock('@festie/shared/hooks', () => ({
  useCrewFaces: () => faces,
  useFestival: () => ({
    getStageColor: (id: string) => (id === 'main' ? 'rgb(1, 2, 3)' : id === 'plain' ? STAGE_COLOR_FALLBACK : 'rgb(9, 9, 9)'),
  }),
}));
vi.mock('@festie/shared/stores', () => ({
  useFestivalStore: (sel: (s: Record<string, unknown>) => unknown) => sel({ days: [], currentFestival: null }),
  useCrewStore: (sel: (s: Record<string, unknown>) => unknown) => sel(crew),
}));
vi.mock('../../hooks/useLastKnownFix', () => ({ useLastKnownFix: () => ({ coord: null, at: null }) }));

import { STAGE_COLOR_FALLBACK } from '@festie/shared/utils';
import CrewFacesRow from './CrewFacesRow';

describe('CrewFacesRow', () => {
  beforeEach(() => {
    faces.length = 0;
    crew.crewMembers = [];
    crew.activeCrew = null;
  });

  it.each(['crewMembers', 'activeCrew'])('shows a photo from %s, and the initial without one', (source) => {
    const members = [{ userId: 'a', avatarKey: 'a', avatarVersion: '3' }, { userId: 'b' }];
    if (source === 'crewMembers') crew.crewMembers = members;
    else crew.activeCrew = { members };
    faces.push(
      { userId: 'a', name: 'Ari', stageId: null, caption: 'Live now', sos: false },
      { userId: 'b', name: 'Bo', stageId: null, caption: 'Live now', sos: false },
    );
    const { container } = render(<CrewFacesRow />);
    const images = container.querySelectorAll('img');
    expect(images).toHaveLength(1);
    expect(images[0]).toHaveAttribute('src', '/uploads/avatars/a.webp?v=3');
    expect(container.querySelectorAll('[data-letters="B"]')).toHaveLength(1);
  });

  it('renders nothing when nobody else is in the crew', () => {
    const { container } = render(<CrewFacesRow />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows each member with a caption and rings the avatar in the stage colour', () => {
    faces.push(
      { userId: 'a', name: 'Ari', stageId: 'main', caption: '4 min walk', sos: false },
      { userId: 'b', name: 'Bo', stageId: null, caption: 'Seen 12 min ago', sos: false },
    );
    render(<CrewFacesRow />);
    expect(screen.getByText('4 min walk')).toBeInTheDocument();
    expect(screen.getByText('Seen 12 min ago')).toBeInTheDocument();
    const ring = screen.getByText('Ari').parentElement!.querySelector('span');
    expect(ring).toHaveStyle({ borderColor: 'rgb(1, 2, 3)' });
  });

  it('makes the scrolling row keyboard-focusable and gives names a full-text title', () => {
    faces.push({ userId: 'a', name: 'Alexandrina', stageId: null, caption: 'At Plain', sos: false });
    render(<CrewFacesRow />);
    const list = screen.getByRole('list', { name: 'Crew faces' });
    expect(list).toHaveAttribute('tabindex', '0');
    expect(screen.getByText('Alexandrina')).toHaveAttribute('title', 'Alexandrina');
  });

  it('falls back to a defined border token when the stage has no colour', () => {
    faces.push({ userId: 'a', name: 'Ari', stageId: 'plain', caption: 'At Plain', sos: false });
    render(<CrewFacesRow />);
    const ring = screen.getByText('Ari').parentElement!.querySelector('span') as HTMLElement;
    expect(ring.style.borderColor).toBe('var(--color-border)');
  });
});

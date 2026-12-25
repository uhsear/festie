import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PICTURES, PICTURE_LOW_WINDOW, pictureSlot, pictureSlotSmall } from '@festie/shared/illustrations';
import EmptyState from './EmptyState';
import '@/test-a11y';

describe('EmptyState', () => {
  it('renders title', () => {
    render(<EmptyState title="No picks yet" />);
    expect(screen.getByText('No picks yet')).toBeInTheDocument();
  });

  it('renders the title as h2 so it follows a page h1 without skipping a level', () => {
    render(<EmptyState title="Empty" />);
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Empty');
  });

  it('balances the title and description lines so a short title never leaves one orphan word', () => {
    render(<EmptyState title="This festival isn't mapped yet" description="Add a location to see it here." />);
    expect(screen.getByRole('heading', { level: 2 })).toHaveClass('text-balance');
    expect(screen.getByText('Add a location to see it here.')).toHaveClass('text-pretty');
  });

  it('compact shows the words, the button and the alert, with no drawing and no 200px floor', () => {
    const { container } = render(
      <EmptyState title="Couldn't load polls" description="Try again." illustration="loadError" compact cta={{ label: 'Retry', onClick: vi.fn() }} />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load polls");
    expect(screen.getByText('Try again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(container.querySelector('.empty-state-illustration, svg, img')).toBeNull();
    expect(container.firstElementChild).toHaveClass('min-h-0');
    expect(container.firstElementChild).not.toHaveClass('min-h-[200px]');
  });

  it("compact draws no icon and no drawing of the caller, and its buttons are quiet", () => {
    render(
      <EmptyState
        title="No activity yet"
        compact
        icon={<span data-testid="empty-icon" />}
        art={<span data-testid="art" />}
        cta={{ label: 'Go', onClick: vi.fn() }}
      />,
    );
    expect(screen.queryByTestId('empty-icon')).toBeNull();
    expect(screen.queryByTestId('art')).toBeNull();
    expect(screen.getByRole('button')).not.toHaveClass('bg-accent-aqua');
  });

  it('a failed load is an alert with words and a button, and no picture', () => {
    const { container } = render(
      <EmptyState title="Couldn't load festivals" illustration="loadError" cta={{ label: 'Try again', onClick: vi.fn() }} />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load festivals");
    expect(screen.getByRole('button', { name: 'Try again' })).toHaveClass('bg-accent-aqua');
    expect(container.querySelector('.empty-state-illustration, svg, img')).toBeNull();
  });

  it('a search that found nothing shows words and one quiet button', () => {
    const { container } = render(
      <EmptyState title="No sets match" illustration="lineup" filtered cta={{ label: 'Clear filters', onClick: vi.fn() }} />,
    );
    expect(container.querySelector('.empty-state-illustration')).toBeNull();
    expect(screen.getByRole('button', { name: 'Clear filters' })).not.toHaveClass('bg-accent-aqua');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it("draws the caller's own drawing in place of the picture, and one help line after the buttons", () => {
    const { container } = render(
      <EmptyState title="You're in" illustration="crew" art={<span data-testid="art" />} cta={{ label: 'Go', onClick: vi.fn() }} help="You can leave at any time." />,
    );
    expect(screen.getByTestId('art')).toBeInTheDocument();
    expect(container.querySelector('.empty-state-illustration')).toBeNull();
    const help = screen.getByText('You can leave at any time.');
    expect(screen.getByRole('button').compareDocumentPosition(help) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("does not fade in over the caller's own drawing, which moves by itself, and fades in for every other state", () => {
    const art = <span />;
    const fade = (props: Partial<Parameters<typeof EmptyState>[0]>) =>
      (render(<EmptyState title="You're in" {...props} />).container.firstElementChild as HTMLElement).style.animationName;
    expect(fade({ art })).toBe('none');
    for (const props of [{}, { illustration: 'crew' as const }, { art, compact: true }, { art, filtered: true }]) expect(fade(props)).toBe('');
  });

  it('titles a page of its own one step larger than a state inside a page', () => {
    const { rerender } = render(<EmptyState title="Link gone" page />);
    expect(screen.getByRole('heading')).toHaveClass('type-display-lg');
    rerender(<EmptyState title="Link gone" />);
    expect(screen.getByRole('heading')).toHaveClass('type-heading');
  });

  it('keeps the illustration and the 200px floor by default', () => {
    const { container } = render(<EmptyState title="No picks yet" illustration="picks" />);
    expect(container.querySelector('.empty-state-illustration')).toBeInTheDocument();
    expect(container.firstElementChild).toHaveClass('min-h-[200px]');
  });

  it('renders the title as h1 when the empty state is the whole page', () => {
    render(<EmptyState title="Empty" headingLevel={1} />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Empty');
  });

  it('renders description when provided', () => {
    render(
      <EmptyState title="Empty" description="Start by browsing the schedule" />,
    );
    expect(screen.getByText('Start by browsing the schedule')).toBeInTheDocument();
  });

  it('does not render description when not provided', () => {
    const { container } = render(<EmptyState title="Empty" />);
    const paragraphs = container.querySelectorAll('p');
    expect(paragraphs.length).toBe(0);
  });

  it('draws no icon, because a state shows its picture or words only', () => {
    render(
      <EmptyState
        title="Empty"
        icon={<span data-testid="empty-icon">star</span>}
      />,
    );
    expect(screen.queryByTestId('empty-icon')).toBeNull();
  });

  it('does not render icon section when not provided', () => {
    const { container } = render(<EmptyState title="Empty" />);
    expect(container.querySelector('.text-text-muted')).not.toBeInTheDocument();
  });

  it('renders CTA button when provided', () => {
    const onClick = vi.fn();
    render(
      <EmptyState
        title="Empty"
        cta={{ label: 'Browse Schedule', onClick }}
      />,
    );
    expect(screen.getByRole('button', { name: 'Browse Schedule' })).toBeInTheDocument();
  });

  it('fires CTA onClick when clicked', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <EmptyState
        title="Empty"
        cta={{ label: 'Go', onClick }}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Go' }));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('does not render CTA button when not provided', () => {
    render(<EmptyState title="Empty" />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('applies custom className', () => {
    const { container } = render(<EmptyState title="Empty" className="mt-8" />);
    expect(container.firstElementChild?.className).toContain('mt-8');
  });

  it('centers content', () => {
    const { container } = render(<EmptyState title="Empty" />);
    const el = container.firstElementChild;
    expect(el?.className).toContain('items-center');
    expect(el?.className).toContain('text-center');
  });

  it('renders a secondary CTA that calls its handler', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <EmptyState
        title="Empty"
        cta={{ label: 'Create', onClick: vi.fn() }}
        secondaryCta={{ label: 'Join', onClick }}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Join' }));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('hides the slot from screen readers and leaves its size to the stylesheet, which holds the two shared slots', () => {
    const { container } = render(<EmptyState title="Empty" illustration="picks" />);
    const slot = container.querySelector('.empty-state-illustration');
    expect(slot).toHaveAttribute('aria-hidden', 'true');
    // An inline size would beat the media rule.
    expect(slot).not.toHaveAttribute('style');
    const css = readFileSync(join(__dirname, '../../styles/theme.css'), 'utf8');
    const size = (s: { width: number; height: number }) => String.raw`\.empty-state-illustration \{\s*width: ${s.width}px;\s*height: ${s.height}px;\s*\}`;
    expect(css).toMatch(new RegExp(`^${size(pictureSlot)}`, 'm'));
    expect(css).toMatch(new RegExp(String.raw`@media \(max-height: ${PICTURE_LOW_WINDOW}px\) \{\s*${size(pictureSlotSmall)}`));
  });

  it.each([
    ['picks', 'picks', 'fill-accent-aqua'],
    ['notFound', 'notFound', 'fill-accent-aqua'],
    ['offline', 'offline', 'fill-accent-amber'],
  ] as const)('draws %s as the %s picture in the theme colours once its chunk loads', async (illustration, picture, flagFill) => {
    const { container } = render(<EmptyState title="Empty" illustration={illustration} />);
    await waitFor(() => expect(container.querySelector('svg')).not.toBeNull());
    const { quiet, ink, flag } = PICTURES[picture];
    const drawn = [...container.querySelectorAll('path')].map((p) => [p.getAttribute('d'), p.getAttribute('class'), p.getAttribute('fill-opacity')]);
    expect(drawn).toEqual([
      ...(quiet ? [[quiet, 'fill-text-primary', '0.3']] : []),
      ...(ink ? [[ink, 'fill-text-primary', null]] : []),
      [flag, flagFill, null],
    ]);
  });
});

describe('EmptyState illustration chunk unavailable', () => {
  it('keeps the slot, title and description and draws no art', async () => {
    vi.resetModules();
    vi.doMock('@festie/shared/illustrations', () => {
      throw new Error('Failed to fetch dynamically imported module');
    });
    const { default: Fresh } = await import('./EmptyState');
    const { container, unmount } = render(<Fresh title="Offline" description="Try later." illustration="offline" />);
    expect(screen.getByText('Offline')).toBeInTheDocument();
    expect(screen.getByText('Try later.')).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 20));
    expect(container.querySelector('.empty-state-illustration')).toBeEmptyDOMElement();
    unmount();
    vi.doUnmock('@festie/shared/illustrations');
    vi.resetModules();
  });
});

describe('EmptyState with a picture', () => {
  it('has no structural a11y violations', async () => {
    const { container } = render(<EmptyState title="No picks yet" description="Browse." illustration="picks" />);
    await expect(container).toBeAccessible();
  });
});

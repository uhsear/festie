import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import NextLead, { type NextLeadProps } from './NextLead';

const base: NextLeadProps = {
  size: 'list',
  label: 'Next for you',
  big: 'in 40 min',
  name: 'Beta Collective',
  stageName: 'Forest Stage',
  spoken: 'Next for you: Beta Collective at Forest Stage, in 40 min. Open Now and Next.',
  leaveNow: false,
  timing: null,
  onOpen: vi.fn(),
};

describe('NextLead over a list', () => {
  it('is one button that says the whole answer', async () => {
    const onOpen = vi.fn();
    render(<NextLead {...base} onOpen={onOpen} />);
    await userEvent.click(screen.getByRole('button', { name: base.spoken }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByText('in 40 min')).toBeInTheDocument();
  });

  it('works for a stage that is not known', () => {
    render(<NextLead {...base} stageName={null} />);
    expect(screen.queryByText('Forest Stage')).not.toBeInTheDocument();
  });
});

describe('NextLead on Now & Next', () => {
  const page: NextLeadProps = { ...base, size: 'page', walk: '2 min walk', crewLine: 'jordan, sam and 3 more go', timing: 'There by about 6:33 PM. Beta Collective starts 7:10 PM' };

  it('opens the set from its name and the way from Guide me', async () => {
    const onOpen = vi.fn();
    const onGuide = vi.fn();
    render(<NextLead {...page} onOpen={onOpen} onGuide={onGuide} />);
    expect(screen.getByRole('heading', { level: 2, name: 'Beta Collective' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Guide me' }));
    expect(onGuide).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Beta Collective' }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(screen.getByText('2 min walk')).toBeInTheDocument();
    expect(screen.getByText('jordan, sam and 3 more go')).toBeInTheDocument();
    expect(screen.getByText(page.timing!)).toBeInTheDocument();
  });

  it('keeps Guide me without a recent position, and has neither without a place for the stage', () => {
    const { rerender } = render(<NextLead {...page} timing={null} onGuide={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Guide me' })).toBeInTheDocument();
    expect(screen.queryByText(/There by about/)).not.toBeInTheDocument();
    rerender(<NextLead {...page} />);
    expect(screen.queryByRole('button', { name: 'Guide me' })).not.toBeInTheDocument();
    expect(screen.queryByText(/There by about/)).not.toBeInTheDocument();
  });

  it('leaves no empty line under Guide me without a timing', () => {
    render(<NextLead {...page} timing={null} onGuide={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Guide me' }).nextElementSibling).toBeNull();
  });

  it('says leave now once, in the minute it appears', () => {
    const { rerender } = render(<NextLead {...page} onGuide={vi.fn()} />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    rerender(<NextLead {...page} onGuide={vi.fn()} leaveNow />);
    expect(screen.getByRole('status')).toHaveTextContent('Leave now');
    const shown = screen.getAllByText('Leave now').filter((el) => !el.closest('[role=status]'));
    expect(shown).toHaveLength(1);
    expect(shown[0]!.closest('[aria-hidden=true]')).not.toBeNull();
  });
});

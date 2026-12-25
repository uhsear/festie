import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import CrewLead from './CrewLead';

describe('CrewLead', () => {
  it('has its title as a heading outside every button, with the sign hidden', () => {
    render(<CrewLead sign={<svg />} title="Ferris wheel" tag="Next meeting point" figure="8:00 PM" onMenu={() => {}} actions={<button>Guide me</button>} />);
    const heading = screen.getByRole('heading', { level: 2, name: 'Ferris wheel' });
    expect(heading.closest('button')).toBeNull();
    expect(heading.querySelector('button')).toBeNull();
    expect(heading.querySelector('svg')!.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(screen.getAllByRole('heading')).toHaveLength(1);
  });

  it('makes the figure the heading when it is the whole answer', () => {
    render(<CrewLead figure="All settled up" />);
    expect(screen.getByRole('heading', { level: 2, name: 'All settled up' })).toBeInTheDocument();
  });

  it('puts the name into the spoken label of the three dots', async () => {
    const onMenu = vi.fn();
    render(<CrewLead title="Ferris wheel" onMenu={onMenu} />);
    await userEvent.click(screen.getByRole('button', { name: 'More for Ferris wheel' }));
    expect(onMenu).toHaveBeenCalledTimes(1);
  });

  it('draws only the parts it gets', () => {
    const { container } = render(<CrewLead title="Room for 16 more" inline actions={<button>Invite</button>} />);
    expect(container).toHaveTextContent(/^Room for 16 moreInvite$/);
    expect(container.querySelectorAll('p')).toHaveLength(0);
  });

  it('fades in another answer, but not the first one and not a figure that counts down', () => {
    const { container, rerender } = render(<CrewLead title="Ferris wheel" figure="8:00 PM" unit="in 2 min" />);
    const fading = () => container.querySelectorAll('.starting\\:opacity-0').length;
    expect(fading()).toBe(0);
    rerender(<CrewLead title="Ferris wheel" figure="8:00 PM" unit="in 1 min" />);
    expect(fading()).toBe(0);
    rerender(<CrewLead title="Check in by 7:35 PM" figure="24 min left" />);
    expect(fading()).toBe(2);
  });

  it('keeps the focus on its button when another answer takes the lead', () => {
    const { rerender } = render(<CrewLead title="Ferris wheel" onMenu={() => {}} />);
    const dots = screen.getByRole('button', { name: 'More for Ferris wheel' });
    dots.focus();
    rerender(<CrewLead title="Main gate" onMenu={() => {}} />);
    expect(screen.getByRole('button', { name: 'More for Main gate' })).toHaveFocus();
  });
});

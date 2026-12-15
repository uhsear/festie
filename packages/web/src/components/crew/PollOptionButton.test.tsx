import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PollOptionButton from './PollOptionButton';

describe('PollOptionButton', () => {
  const defaultProps = {
    pollId: 'poll-1',
    optionIndex: 0,
    text: 'Option A',
    pct: 60,
    isMine: false,
    isWinning: false,
    isPending: false,
    voterLine: '',
    onVote: vi.fn(),
  };

  it('renders the option text', () => {
    render(<PollOptionButton {...defaultProps} />);
    expect(screen.getByText('Option A')).toBeInTheDocument();
  });

  it('displays the percentage', () => {
    render(<PollOptionButton {...defaultProps} pct={75} />);
    expect(screen.getByText('75%')).toBeInTheDocument();
  });

  it('calls onVote with pollId and optionIndex on click', async () => {
    const user = userEvent.setup();
    const onVote = vi.fn();
    render(<PollOptionButton {...defaultProps} onVote={onVote} />);
    await user.click(screen.getByRole('button'));
    expect(onVote).toHaveBeenCalledWith('poll-1', 0);
  });

  it('uses aria-disabled while a vote is pending so focus stays, and ignores clicks', async () => {
    const onVote = vi.fn();
    render(<PollOptionButton {...defaultProps} isPending onVote={onVote} />);
    const button = screen.getByRole('button');
    expect(button).not.toBeDisabled();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    button.focus();
    await userEvent.click(button);
    expect(onVote).not.toHaveBeenCalled();
    expect(button).toHaveFocus();
  });

  it('renders a closed poll as plain text, not a button', () => {
    render(<PollOptionButton {...defaultProps} voterLine="Ana, Ben" isMine isWinning disabled />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('Option A')).toBeInTheDocument();
    expect(screen.getByText('60%')).toBeInTheDocument();
    expect(screen.getByText('Ana, Ben')).toBeInTheDocument();
    expect(screen.getByText('your vote, leading')).toBeInTheDocument();
  });

  it('names the leading option', () => {
    render(<PollOptionButton {...defaultProps} isWinning />);
    expect(screen.getByRole('button', { name: 'Option A, 60 percent, leading' })).toBeInTheDocument();
  });

  it('sets aria-pressed=true when isMine', () => {
    render(<PollOptionButton {...defaultProps} isMine />);
    expect(screen.getByRole('button')).toHaveAttribute('aria-pressed', 'true');
  });

  it('sets aria-pressed=false when not mine', () => {
    render(<PollOptionButton {...defaultProps} isMine={false} />);
    expect(screen.getByRole('button')).toHaveAttribute('aria-pressed', 'false');
  });

  it('sets aria-busy=true when isPending', () => {
    render(<PollOptionButton {...defaultProps} isPending />);
    expect(screen.getByRole('button')).toHaveAttribute('aria-busy', 'true');
  });

  it('applies aqua border when isMine', () => {
    render(<PollOptionButton {...defaultProps} isMine />);
    expect(screen.getByRole('button').className).toContain('border-accent-aqua');
  });

  it('applies neutral hairline border when not selected', () => {
    render(<PollOptionButton {...defaultProps} />);
    // R2: neutral white-0.08 hairline (border-glass-border) replaced border-border.
    expect(screen.getByRole('button').className).toContain('border-glass-border');
  });

  it('renders check icon when isMine', () => {
    const { container } = render(<PollOptionButton {...defaultProps} isMine />);
    // Check icon from lucide-react
    const svg = container.querySelector('svg');
    expect(svg).toBeInTheDocument();
  });

  it('does not render check icon when not mine', () => {
    const { container } = render(<PollOptionButton {...defaultProps} />);
    const svg = container.querySelector('svg');
    expect(svg).toBeNull();
  });

  it('renders progress bar scaled to the vote share', () => {
    const { container } = render(<PollOptionButton {...defaultProps} pct={42} />);
    const bar = container.querySelector('.crew-poll-bar');
    expect(bar).toBeInTheDocument();
    expect(bar!.getAttribute('style')).toContain('scaleX(0.42)');
  });

  it('renders the voter line and includes it in the accessible name', () => {
    render(<PollOptionButton {...defaultProps} voterLine="Ana, Ben" />);
    expect(screen.getByText('Ana, Ben')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Option A, 60 percent, Ana, Ben' })).toBeInTheDocument();
  });
});

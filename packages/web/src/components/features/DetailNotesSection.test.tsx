import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const ro = vi.hoisted(() => ({ value: false }));
vi.mock('@festie/shared/hooks', async (orig) => ({
  ...(await orig<typeof import('@festie/shared/hooks')>()),
  useFestivalReadOnly: () => ro.value,
}));

import DetailNotesSection from './DetailNotesSection';

describe('DetailNotesSection', () => {
  const defaultProps = {
    crewNote: '',
    onCrewChange: vi.fn(),
  };
  const LABEL = 'Crew note (your crew sees this)';

  it('renders only the crew note', () => {
    render(<DetailNotesSection {...defaultProps} />);
    expect(screen.getByText(LABEL)).toBeInTheDocument();
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
    expect(screen.queryByText('Personal Notes')).not.toBeInTheDocument();
  });

  it('exposes the crew note title as a heading', () => {
    render(<DetailNotesSection {...defaultProps} />);
    expect(screen.getByRole('heading', { level: 2, name: LABEL })).toBeInTheDocument();
  });

  it('displays the crew note value', () => {
    render(<DetailNotesSection {...defaultProps} crewNote="VIP area" />);
    expect(screen.getByLabelText(LABEL)).toHaveValue('VIP area');
  });

  it('calls onCrewChange when typed', async () => {
    const onCrewChange = vi.fn();
    render(<DetailNotesSection {...defaultProps} onCrewChange={onCrewChange} />);
    await userEvent.setup().type(screen.getByLabelText(LABEL), 'b');
    expect(onCrewChange).toHaveBeenCalledWith('b');
  });

  it('renders the crew placeholder', () => {
    render(<DetailNotesSection {...defaultProps} />);
    expect(screen.getByPlaceholderText(/Share a note with your crew/)).toBeInTheDocument();
  });

  it.each([
    ['saving', 'Saving…'],
    ['saved', 'Saved'],
    ['queued', 'Saved on this device — will send when online'],
    ['failed', 'Not saved.'],
  ] as const)('renders the %s status', (status, text) => {
    render(<DetailNotesSection {...defaultProps} crewStatus={status} />);
    expect(screen.getByRole('status')).toHaveTextContent(text);
  });

  it('marks a failed note save red and a queued one muted', () => {
    const { rerender } = render(<DetailNotesSection {...defaultProps} crewStatus="failed" />);
    expect(screen.getByRole('status')).toHaveClass('text-text-danger');
    rerender(<DetailNotesSection {...defaultProps} crewStatus="queued" />);
    expect(screen.getByRole('status')).toHaveClass('text-text-muted');
  });

  it('renders nothing visible for idle', () => {
    render(<DetailNotesSection {...defaultProps} />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('calls the retry callback', async () => {
    const onRetryCrew = vi.fn();
    render(<DetailNotesSection {...defaultProps} crewStatus="failed" onRetryCrew={onRetryCrew} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetryCrew).toHaveBeenCalledOnce();
  });

  it('read-only: dims the field, drops the placeholder and points to the read-only note', () => {
    ro.value = true;
    try {
      render(<DetailNotesSection {...defaultProps} />);
      const box = screen.getByLabelText(LABEL);
      expect(box).toHaveAttribute('readonly');
      expect(box).not.toHaveAttribute('placeholder');
      expect(box).toHaveAccessibleDescription(/read-only/i);
      expect(box.className).toContain('text-text-disabled');
    } finally {
      ro.value = false;
    }
  });

  it('uses the shared 16px field style', () => {
    render(<DetailNotesSection {...defaultProps} />);
    expect(screen.getByLabelText(LABEL).className).toContain('text-base');
  });
});

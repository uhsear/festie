import { describe, it, expect, vi, type Mock } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import GridToolbar from './GridToolbar';

function renderToolbar(overrides: Partial<React.ComponentProps<typeof GridToolbar>> = {}) {
  const props = {
    clashCount: 0,
    pickedCount: 0,
    viewAsOn: false,
    onShowClash: vi.fn(),
    zoom: 1,
    onZoom: vi.fn(),
    exporting: false,
    onExport: vi.fn(),
    ...overrides,
  };
  render(<GridToolbar {...props} />);
  return props;
}

describe('GridToolbar', () => {
  it('hides the clash chip when there are no clashes', () => {
    renderToolbar();
    expect(screen.queryByRole('button', { name: /clash/ })).not.toBeInTheDocument();
  });

  it('labels the chip for one and for several clashes', () => {
    const { onShowClash } = renderToolbar({ clashCount: 1 });
    const one = screen.getByRole('button', { name: '1 clash. Open it in Picks.' });
    expect(one).toHaveTextContent('1 clash');
    fireEvent.click(one);
    expect(onShowClash).toHaveBeenCalledOnce();
  });

  it('labels the chip for three clashes', () => {
    renderToolbar({ clashCount: 3 });
    const three = screen.getByRole('button', { name: '3 clashes. Open them in Picks.' });
    expect(three).toHaveTextContent('3 clashes');
  });

  it('says No clashes on a day with picks and no clash, as text', () => {
    renderToolbar({ pickedCount: 2 });
    expect(screen.getByText('No clashes')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /No clashes/ })).not.toBeInTheDocument();
  });

  it('says nothing with no picks or while View as is on', () => {
    renderToolbar({ pickedCount: 0 });
    expect(screen.queryByText('No clashes')).not.toBeInTheDocument();
  });

  it('hides No clashes while View as is on', () => {
    renderToolbar({ pickedCount: 2, viewAsOn: true });
    expect(screen.queryByText('No clashes')).not.toBeInTheDocument();
  });

  it('steps zoom by one level from the middle', () => {
    const { onZoom } = renderToolbar({ zoom: 1 });
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect((onZoom as Mock).mock.calls).toEqual([[0], [2]]);
  });

  it('marks Zoom out unavailable at the smallest level and Zoom in at the largest', () => {
    renderToolbar({ zoom: 0 });
    expect(screen.getByRole('button', { name: 'Zoom out' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: 'Zoom in' })).not.toHaveAttribute('aria-disabled');
  });

  it('marks Zoom in unavailable at the largest level', () => {
    renderToolbar({ zoom: 2 });
    expect(screen.getByRole('button', { name: 'Zoom in' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: 'Zoom out' })).not.toHaveAttribute('aria-disabled');
  });

  it('calls onExport from the share button', () => {
    const { onExport } = renderToolbar();
    fireEvent.click(screen.getByRole('button', { name: 'Share grid as image' }));
    expect(onExport).toHaveBeenCalledOnce();
  });

  it('keeps focus on a zoom button at its limit: aria-disabled, not disabled, and the click does nothing', () => {
    const { onZoom } = renderToolbar({ zoom: 0 });
    const out = screen.getByRole('button', { name: 'Zoom out' });
    expect(out).not.toBeDisabled();
    expect(out).toHaveAttribute('aria-disabled', 'true');
    out.focus();
    fireEvent.click(out);
    expect(onZoom).not.toHaveBeenCalled();
    expect(out).toHaveFocus();
  });

  it('announces the zoom step and ignores a second export while one runs', () => {
    const { onExport } = renderToolbar({ zoom: 1, exporting: true });
    expect(screen.getByRole('status')).toHaveTextContent('Zoom 2 of 3');
    fireEvent.click(screen.getByRole('button', { name: 'Share grid as image' }));
    expect(onExport).not.toHaveBeenCalled();
  });
});

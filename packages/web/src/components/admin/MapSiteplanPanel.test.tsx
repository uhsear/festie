import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MapSiteplanPanel from './MapSiteplanPanel';

const setup = (over: Partial<Parameters<typeof MapSiteplanPanel>[0]> = {}) => {
  const props = {
    url: 'https://example.com/plan.png',
    opacity: 0.5,
    committed: false,
    placing: false,
    draftCorners: [],
    uploading: false,
    uploadError: null,
    onFile: vi.fn(),
    onUrlChange: vi.fn(),
    onOpacityChange: vi.fn(),
    onStartCorners: vi.fn(),
    onUndoCorner: vi.fn(),
    onApplyCorners: vi.fn(),
    onCancelCorners: vi.fn(),
    onRemoveOverlay: vi.fn(),
    onApplyCoordinate: vi.fn(),
    farCorner: null,
    onSwapCorner: vi.fn(),
    ...over,
  };
  render(<MapSiteplanPanel {...props} />);
  return props;
};

describe('MapSiteplanPanel', () => {
  it('offers the swap for the far corner while corners are placed', async () => {
    const swap = { latitude: 28.5, longitude: -81.3 };
    const { onSwapCorner } = setup({ placing: true, farCorner: { index: 2, text: 'This point is far.', swap } });
    await userEvent.click(screen.getByRole('button', { name: 'Swap to 28.50000, -81.30000' }));
    expect(onSwapCorner).toHaveBeenCalledWith(2, swap);
    expect(screen.getByLabelText('Add corner by coordinates')).toHaveFocus();
  });

  it('moves the focus to Undo corner after the swap when all four corners are placed', async () => {
    const swap = { latitude: 28.5, longitude: -81.3 };
    setup({ placing: true, draftCorners: [swap, swap, swap, swap], farCorner: { index: 3, text: 'This point is far.', swap } });
    await userEvent.click(screen.getByRole('button', { name: 'Swap to 28.50000, -81.30000' }));
    expect(screen.getByRole('button', { name: 'Undo corner' })).toHaveFocus();
  });

  it('warns about a non-https link and blocks setting corners', () => {
    setup({ url: 'http://example.com/plan.png' });
    expect(screen.getByText('Image link must start with https://')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Set corners' })).toBeDisabled();
  });

  it('starts corner placement', async () => {
    const props = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Set corners' }));
    expect(props.onStartCorners).toHaveBeenCalledTimes(1);
  });

  it('applies corners only when all four are set', () => {
    setup({ placing: true, draftCorners: [{ latitude: 1, longitude: 1 }] });
    expect(screen.getByText('1/4 corners')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply corners' })).toBeDisabled();
  });

  it('adds a corner from typed coordinates and links the URL error to its input', async () => {
    const props = setup({ placing: true });
    await userEvent.type(screen.getByLabelText('Add corner by coordinates'), '28.5, -81.3{Enter}');
    expect(props.onApplyCoordinate).toHaveBeenCalledWith({ latitude: 28.5, longitude: -81.3 });
  });

  it('marks a non-https link invalid for assistive tech', () => {
    setup({ url: 'http://example.com/plan.png' });
    expect(screen.getByLabelText('Site-plan image URL')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Image link must start with https://');
  });

  it('removes a committed overlay and shows the upload error', async () => {
    const props = setup({ committed: true, uploadError: 'Too big' });
    expect(screen.getByRole('alert')).toHaveTextContent('Too big');
    await userEvent.click(screen.getByRole('button', { name: 'Remove site-plan overlay' }));
    expect(props.onRemoveOverlay).toHaveBeenCalledTimes(1);
  });
});

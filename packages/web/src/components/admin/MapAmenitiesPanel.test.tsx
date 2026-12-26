import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AMENITY_PALETTE, amenityIconPath } from '@festie/shared/utils';
import MapAmenitiesPanel from './MapAmenitiesPanel';

const feature = {
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [1, 2] },
  properties: { id: 'a1', amenityType: AMENITY_PALETTE[0], label: 'North taps' },
} as never;

describe('MapAmenitiesPanel', () => {
  const setup = (armed: unknown = null, amenity: unknown = feature) => {
    const props = {
      amenityTotal: 1,
      amenityFeatures: [amenity as never],
      label: '',
      armed: armed as never,
      onLabelChange: vi.fn(),
      onArm: vi.fn(),
      onRename: vi.fn(),
      onArmMove: vi.fn(),
      onRemove: vi.fn(),
      onApplyCoordinate: vi.fn(),
      far: {},
      onSwap: vi.fn(),
    };
    render(<MapAmenitiesPanel {...props} />);
    return props;
  };

  it('arms a palette type', async () => {
    const props = setup();
    await userEvent.click(screen.getAllByRole('button', { name: /^Place / })[0]!);
    expect(props.onArm).toHaveBeenCalledWith(AMENITY_PALETTE[0]);
  });

  it('draws the type icon, and no emoji, on the palette and the placed row', () => {
    setup();
    const toilet = screen.getByRole('button', { name: 'Place Restrooms' });
    expect(toilet.querySelector('svg path')!.getAttribute('d')).toBe(amenityIconPath('toilet'));
    expect(toilet.textContent).toBe('Restrooms');
    const placed = screen.getByRole('button', { name: 'Remove North taps' }).parentElement!;
    expect(placed.querySelector('svg path')!.getAttribute('d')).toBe(amenityIconPath(AMENITY_PALETTE[0]));
  });

  it('places an armed amenity from typed coordinates', async () => {
    const props = setup({ kind: 'amenity', amenityType: AMENITY_PALETTE[0] });
    await userEvent.type(screen.getByLabelText('Place by coordinates'), '28.5, -81.3{Enter}');
    expect(props.onApplyCoordinate).toHaveBeenCalledWith({ latitude: 28.5, longitude: -81.3 });
  });

  it('names Move and Remove by the type when the label is cleared', () => {
    setup(null, { ...(feature as object), properties: { id: 'a1', amenityType: AMENITY_PALETTE[0], label: '  ' } });
    const type = screen.getAllByRole('button', { name: /^Remove / })[0]!.getAttribute('aria-label')!.slice('Remove '.length);
    expect(type.trim()).not.toBe('');
    expect(screen.getByRole('button', { name: `Move ${type}` })).toBeTruthy();
  });

  it('moves and removes a placed amenity', async () => {
    const props = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Move North taps' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove North taps' }));
    expect(props.onArmMove).toHaveBeenCalledWith('a1');
    expect(props.onRemove).toHaveBeenCalledWith('a1');
  });
});

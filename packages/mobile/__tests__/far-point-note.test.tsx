// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { farMapPoints } from '@festie/shared/utils';
import FarPointNote from '../components/admin/festival-map/FarPointNote';
import { read } from './read-source';

const mocks = vi.hoisted(() => ({
  press: undefined as (() => void) | undefined,
  host: ({ children }: { children?: ReactNode }) => children ?? null,
}));
vi.mock('react-native', () => ({ View: mocks.host, Text: mocks.host }));
vi.mock('../components/Button', () => ({
  default: ({ onPress, label }: { onPress: () => void; label: string }) => {
    mocks.press = onPress;
    return label;
  },
}));
vi.mock('../components/admin/festival-map/styles', () => ({ useStyles: () => ({}) }));

const venue = { latitude: 28.5383, longitude: -81.3792 };
const farOf = (latitude: number, longitude: number) =>
  farMapPoints({ venue, stages: [{ id: 's1', name: 'Wood', color: '', latitude, longitude }], mapConfig: null }).byId.s1;

describe('the far point warning on the phone map editor', () => {
  it('warns about swapped coordinates and swaps only on a press', () => {
    const onSwap = vi.fn();
    const html: string = renderToStaticMarkup(<FarPointNote far={farOf(-81.378, 28.5375)} onSwap={onSwap} />);
    expect(html).toMatch(/^This point is \d+ (km|mi) from the venue\. Latitude and longitude look swapped\.Swap to 28\.53750, -81\.37800$/);
    expect(onSwap).not.toHaveBeenCalled();
    mocks.press!();
    expect(onSwap).toHaveBeenCalledWith({ latitude: 28.5375, longitude: -81.378 });
  });

  it('shows nothing for a point on the site, and no button when a swap does not help', () => {
    expect(renderToStaticMarkup(<FarPointNote far={farOf(28.54, -81.38)} onSwap={vi.fn()} />)).toBe('');
    expect(renderToStaticMarkup(<FarPointNote far={farOf(48.85, 2.35)} onSwap={vi.fn()} />)).not.toContain('Swap to');
  });

  it.each(['VenueSection', 'StageLocationsSection', 'AmenitiesSection', 'ZonesSection', 'SitePlanSection'])('%s shows it', (section) => {
    expect(read(`components/admin/festival-map/${section}.tsx`)).toContain('<FarPointNote far={far');
  });
});

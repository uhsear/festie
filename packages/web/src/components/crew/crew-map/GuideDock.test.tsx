import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MapDockSlot, MapGuide } from './FestivalMap';

vi.mock('./GuideLine', () => ({
  default: ({ onEnd, onChangePlace }: { onEnd: () => void; onChangePlace: () => void }) => (
    <>
      <button onClick={onEnd}>End</button>
      <button onClick={onChangePlace}>Change place</button>
    </>
  ),
}));

import GuideDock from './GuideDock';

const slot = (form: 'phone' | 'panel', onHeight = vi.fn()) =>
  ({ model: { shape: { form, panelWidth: form === 'panel' ? 360 : null } }, top: 60, onHeight }) as unknown as MapDockSlot;
const guideOf = (more: Partial<MapGuide> = {}) => ({ onEnd: vi.fn(), onChangePlace: vi.fn(), ...more }) as unknown as MapGuide;

describe('GuideDock', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([['phone', 120 + 8], ['panel', 120 + 12]] as const)('tells the map how much of it the guide covers on a %s', (form, covered) => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(120);
    const onHeight = vi.fn();
    render(<GuideDock dock={slot(form, onHeight)} guide={guideOf()} />);
    expect(onHeight).toHaveBeenLastCalledWith(covered);
    expect(screen.getByTestId('guide-dock').style.width).toBe(form === 'panel' ? '360px' : '');
  });

  it.each(['End', 'Change place'])('%s gives the focus to the dock that comes back', async (name) => {
    const page = (guiding: boolean) => (
      <div>{guiding ? <GuideDock dock={slot('phone')} guide={guideOf({ onEnd: leave, onChangePlace: leave })} /> : <div tabIndex={-1} data-dock-key="rest">dock</div>}</div>
    );
    const { rerender } = render(page(true));
    function leave() {
      rerender(page(false));
    }
    fireEvent.click(screen.getByRole('button', { name }));
    await waitFor(() => expect(screen.getByText('dock')).toHaveFocus());
  });
});

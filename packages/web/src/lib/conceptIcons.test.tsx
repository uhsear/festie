import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { FESTIE_ICONS } from '@festie/shared/brand';
import { CONCEPT_ICON } from './conceptIcons';

const draw = (key: keyof typeof CONCEPT_ICON, solid?: boolean) => {
  const Icon = CONCEPT_ICON[key];
  return render(<Icon className="w-5 h-5" aria-hidden="true" solid={solid} />).container.querySelector('svg')!;
};

describe('CONCEPT_ICON', () => {
  it("draws the picks as Festie's own sign", () => {
    expect(draw('picks')).toHaveAttribute('data-icon', 'picks');
  });

  it('fills the flag of a meeting point whose place is set, and draws a line for the others', () => {
    const set = draw('meetUp', true);
    expect(set).toHaveAttribute('data-icon', 'meet');
    expect(set).toHaveAttribute('fill', 'currentColor');
    expect(set.querySelectorAll('path')[1]).toHaveAttribute('d', FESTIE_ICONS.meet.solid[1]);
    expect(draw('meetUp')).toHaveAttribute('fill', 'none');
  });

  it('keeps `solid` off the Lucide signs, and passes them the rest', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const spot = draw('emergencySpot', true);
    // React does not write an unknown boolean on an svg element. It logs an error.
    expect(logged).not.toHaveBeenCalled();
    logged.mockRestore();
    expect(spot).toHaveClass('w-5', 'h-5');
    expect(spot).toHaveAttribute('aria-hidden', 'true');
  });
});

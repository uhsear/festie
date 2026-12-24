import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import type { Priority } from '@festie/shared/types';
import PriorityIcon from './PriorityIcon';

describe('PriorityIcon', () => {
  it('falls back to the want-to-see glyph for a NULL legacy priority', () => {
    const legacy = null as unknown as Priority;
    const drawn = (priority: Priority) => render(<PriorityIcon priority={priority} />).container.innerHTML;
    expect(drawn(legacy)).toBe(drawn('want-to-see'));
    expect(drawn(legacy)).toContain('<path');
  });

  it('draws a pick solid and an option as an outline', () => {
    const fill = (filled?: boolean) =>
      render(<PriorityIcon priority="must" filled={filled} />).container.querySelector('svg')?.getAttribute('fill');
    expect(fill(true)).toBe('currentColor');
    expect(fill()).toBe('none');
  });

  it('draws a different mark for each priority', () => {
    const shape = (priority: Priority) =>
      render(<PriorityIcon priority={priority} />).container.querySelector('path')?.getAttribute('d');
    expect(new Set([shape('must'), shape('want-to-see'), shape('maybe')]).size).toBe(3);
  });
});

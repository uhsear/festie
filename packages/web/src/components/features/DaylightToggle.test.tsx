import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

let theme = 'stage';
vi.mock('@festie/shared/stores/uiStore', () => ({
  useUIStore: (sel: (s: Record<string, unknown>) => unknown) => sel({ theme, setTheme: vi.fn() }),
}));

import DaylightToggle from './DaylightToggle';

describe('DaylightToggle', () => {
  it('swaps the Sun glyph for a Moon when on, so state is not colour-only', () => {
    theme = 'stage';
    const { container, rerender } = render(<DaylightToggle />);
    expect(container.querySelector('.lucide-sun')).not.toBeNull();
    theme = 'daylight';
    rerender(<DaylightToggle />);
    expect(container.querySelector('.lucide-moon')).not.toBeNull();
    expect(screen.getByTestId('daylight-toggle')).toHaveAttribute('aria-pressed', 'true');
  });
});

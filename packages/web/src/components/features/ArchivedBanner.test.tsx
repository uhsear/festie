import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ArchivedBanner from './ArchivedBanner';

const readOnly = vi.hoisted(() => ({ value: false }));
vi.mock('@festie/shared/hooks', () => ({ useFestivalReadOnly: () => readOnly.value }));

describe('ArchivedBanner', () => {
  it('says nothing for an active festival', () => {
    readOnly.value = false;
    render(<ArchivedBanner />);
    expect(screen.queryByTestId('archived-banner')).toBeNull();
  });

  it('keeps an empty status region mounted so a switch to archived is announced', () => {
    readOnly.value = false;
    render(<ArchivedBanner />);
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('names the archived, read-only state', () => {
    readOnly.value = true;
    render(<ArchivedBanner />);
    expect(screen.getByRole('status').textContent).toContain('Archived \u00b7 read-only');
  });
});

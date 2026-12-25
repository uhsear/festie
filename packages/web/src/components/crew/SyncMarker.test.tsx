import { afterEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { FAILED_ROW_LABEL, PENDING_ROW_LABEL } from '@festie/shared/utils';
import SyncMarker from './SyncMarker';

const initial = useUIStore.getState();
afterEach(() => useUIStore.setState(initial, true));

describe('SyncMarker', () => {
  it('shows a failed write as failed, not as one that still waits', () => {
    useUIStore.setState({ failedSync: [{ clientId: 'tent' } as (typeof initial.failedSync)[number]] });
    render(<SyncMarker item={{ id: 'tent', _optimistic: true }} />);
    const mark = screen.getByText(FAILED_ROW_LABEL).parentElement!;
    expect(mark).toHaveClass('text-text-danger');
    expect(mark.querySelector('.lucide-circle-alert')).not.toBeNull();
  });

  it('shows a waiting write with a hollow dot, and nothing for a sent one', () => {
    const { container, rerender } = render(<SyncMarker item={{ id: 'tent', _optimistic: true }} />);
    const mark = screen.getByText(PENDING_ROW_LABEL).parentElement!;
    expect(mark).not.toHaveClass('text-text-danger');
    expect(mark.querySelector('.border-accent-amber')).not.toBeNull();
    rerender(<SyncMarker item={{ id: 'tent' }} />);
    expect(container).toBeEmptyDOMElement();
  });
});

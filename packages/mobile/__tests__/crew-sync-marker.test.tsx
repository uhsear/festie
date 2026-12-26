// What the marker of a crew row says and speaks: a write that failed is never one that still waits.
// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FAILED_ROW_LABEL, FAILED_ROW_SHORT_LABEL, PENDING_ROW_LABEL } from '@festie/shared/utils';
import CrewSyncMarker from '../components/CrewSyncMarker';

const h = vi.hoisted(() => ({ failedSync: [] as { clientId: string }[] }));
vi.mock('react-native', () => ({
  View: ({ children, accessibilityLabel }: { children?: ReactNode; accessibilityLabel?: string }) => <div aria-label={accessibilityLabel}>{children}</div>,
}));
vi.mock('@festie/shared/stores', () => ({ useUIStore: (pick: (state: typeof h) => unknown) => pick(h) }));
vi.mock('../hooks/useTokens', () => ({ useTokens: () => ({ colors: { text: { danger: 'red', secondary: 'grey' } } }) }));
vi.mock('../components/StatusWord', () => ({
  default: ({ kind, style, children }: { kind: string; style: { color: string }; children: string }) => `[${kind} ${style.color}]${children}`,
}));

const draw = (item: { id: string; _optimistic?: boolean }): string => renderToStaticMarkup(<CrewSyncMarker item={item} />).replaceAll('&#x27;', "'");
beforeEach(() => (h.failedSync = []));

describe('CrewSyncMarker', () => {
  it.each([true, undefined])('says that a failed write did not go, to eye and ear, never that it waits (queued: %s)', (_optimistic) => {
    h.failedSync = [{ clientId: 'tent' }];
    const html = draw({ id: 'tent', _optimistic });
    expect(html).toContain(`[failed red]${FAILED_ROW_LABEL}`);
    expect(html).toContain(`aria-label="${FAILED_ROW_SHORT_LABEL}"`);
    expect(html).not.toContain(PENDING_ROW_LABEL);
  });

  it('says that a queued write waits, also while another one has failed', () => {
    h.failedSync = [{ clientId: 'stove' }];
    const html = draw({ id: 'tent', _optimistic: true });
    expect(html).toContain(`[waiting grey]${PENDING_ROW_LABEL}`);
    expect(html).toContain(`aria-label="${PENDING_ROW_LABEL}"`);
    expect(html).not.toContain(FAILED_ROW_SHORT_LABEL);
  });

  it('says nothing about a sent one', () => expect(draw({ id: 'tent' })).toBe(''));
});

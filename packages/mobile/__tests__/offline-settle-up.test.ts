// Source-level guards for a settle-up recorded offline (no RN renderer in mobile vitest). The behaviour itself is
// tested in packages/shared/src/stores/crewStore.offline.test.ts.
import { describe, expect, it } from 'vitest';
import { read } from './read-source';

const src = read('components/CrewExpenses.tsx');

describe('offline settle-up on mobile', () => {
  it('asks the shared helper per recipient and says why the button is off', () => {
    expect(src).toContain('const waiting = isPaymentWaiting(expenses, currentUserId, s.toUserId);');
    expect(src).toContain('{waiting && !readOnly ? <Text style={styles.splitHint}>{paymentWaitingNote(s.toName)}</Text> : null}');
  });

  it('reads the unsent payments of this crew only', () => {
    expect(src).toContain('...unsentPayments.filter((p) => p.crew_id === crewId), ...loadedExpenses]');
  });

  it('marks the unsent payment and offers no Undo on it', () => {
    const payments = src.slice(src.indexOf('payments.map((p) => ('));
    expect(payments).toContain('<CrewSyncMarker item={p} />');
    expect(payments).toContain('p.paid_by === currentUserId && !isPending(p) ?');
  });
});

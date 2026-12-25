import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  QUEUED_WRITE_MESSAGE,
  UNDO_WINDOW_MS,
  FAILED_ROW_LABEL,
  changedMeetingPointFields,
  mergeMeetingPointEdit,
  failedBarText,
  offlineBarText,
  exitBalanceNotice,
  createSettleUpFlow,
  payOptionsFor,
  isPending,
  deleteCrewConfirmMessage,
  leaveCrewConfirmMessage,
  paymentReceiptMessage,
  removeExpenseConfirmMessage,
  rowSyncState,
  scheduleUndoable,
  undoPaymentConfirmMessage,
  writeOutcomeMessage,
  writeOutcomeOf,
} from './crewWrites';
import type { CrewMeetingPoint, CrewSettlement } from '../types';

describe('write outcome copy', () => {
  it('treats the synthetic queued result as queued and anything else as sent', () => {
    expect(writeOutcomeOf({ id: 'POST:/x:1', _optimistic: true })).toBe('queued');
    expect(writeOutcomeOf({ ok: true, _optimistic: true })).toBe('queued');
    expect(writeOutcomeOf({ id: 'e1' })).toBe('sent');
    expect(writeOutcomeOf(undefined)).toBe('sent');
  });

  it('never shows the sent copy for a queued write', () => {
    expect(writeOutcomeMessage('queued', 'Expense added')).toBe(QUEUED_WRITE_MESSAGE);
    expect(writeOutcomeMessage('sent', 'Expense added')).toBe('Expense added');
  });

  it('isPending marks only optimistic placeholders', () => {
    expect(isPending({ _optimistic: true })).toBe(true);
    expect(isPending({ _optimistic: false })).toBe(false);
    expect(isPending({})).toBe(false);
    expect(isPending(null)).toBe(false);
  });

  it('rowSyncState flags a failed replay and marks queued rows pending', () => {
    expect(rowSyncState({ id: 'POST:/a:1', _optimistic: true }, ['POST:/a:1'])).toBe('failed');
    expect(rowSyncState({ id: 'POST:/a:2', _optimistic: true }, ['POST:/a:1'])).toBe('pending');
    expect(rowSyncState({ id: 'e1' }, [])).toBeNull();
  });

  it('rowSyncState flags every row of a refused packing batch, and no row of another write', () => {
    const batch = 'POST:/crews/c1/packing/batch:1';
    for (const id of [`${batch}-0`, `${batch}-11`]) expect(rowSyncState({ id, _optimistic: true }, [batch])).toBe('failed');
    expect(rowSyncState({ id: `${batch}1-0`, _optimistic: true }, [batch])).toBe('pending');
  });
});

describe('meeting point edits', () => {
  const point: CrewMeetingPoint = {
    id: 'm1',
    crew_id: 'c1',
    created_by: 'u1',
    label: 'Gate',
    location: 'North',
    type: 'general',
    meet_at: '2026-06-01T15:00:00.000Z',
    stage_reference: null,
    latitude: 1,
    longitude: 2,
    recurs_daily: true,
    active: true,
    created_at: '2026-06-01T00:00:00Z',
    coming: ['u2'],
  };
  const untouched = { label: 'Gate', location: 'North', type: 'during', stageReference: null, latitude: 1, longitude: 2 };

  it('finds no change in an untouched form, also for a legacy type or an empty stage', () => {
    expect(changedMeetingPointFields(point, untouched)).toEqual({});
    expect(changedMeetingPointFields({ ...point, stage_reference: '' }, untouched)).toEqual({});
  });

  it('keeps only the changed fields, with the coordinates as a pair', () => {
    expect(changedMeetingPointFields(point, { ...untouched, label: 'West gate' })).toEqual({ label: 'West gate' });
    expect(changedMeetingPointFields(point, { ...untouched, type: 'emergency' })).toEqual({ type: 'emergency' });
    expect(changedMeetingPointFields(point, { ...untouched, longitude: 3 })).toEqual({ latitude: 1, longitude: 3 });
    expect(changedMeetingPointFields({ ...point, stage_reference: 'Main' }, untouched)).toEqual({ stageReference: null });
  });

  it('merges every request key onto its row key', () => {
    const edit = {
      label: 'Tent',
      location: 'South',
      type: 'emergency',
      meetAt: '2026-06-02T15:00:00.000Z',
      stageReference: 'Main',
      latitude: 3,
      longitude: 4,
      recursDaily: false,
    };
    expect(mergeMeetingPointEdit(point, edit)).toEqual({
      ...point,
      label: 'Tent',
      location: 'South',
      type: 'emergency',
      meet_at: '2026-06-02T15:00:00.000Z',
      stage_reference: 'Main',
      latitude: 3,
      longitude: 4,
      recurs_daily: false,
    });
  });

  it('leaves the keys the request does not hold alone, and applies a null', () => {
    expect(mergeMeetingPointEdit(point, { meetAt: null })).toEqual({ ...point, meet_at: null });
  });
});

describe('scheduleUndoable', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('commits once after the undo window, not before', () => {
    vi.useFakeTimers();
    const commit = vi.fn();
    scheduleUndoable(commit);
    vi.advanceTimersByTime(UNDO_WINDOW_MS - 1);
    expect(commit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(commit).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(UNDO_WINDOW_MS);
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('never commits when undone inside the window', () => {
    vi.useFakeTimers();
    const commit = vi.fn();
    const action = scheduleUndoable(commit);
    vi.advanceTimersByTime(UNDO_WINDOW_MS - 100);
    expect(action.undo()).toBe(true);
    vi.advanceTimersByTime(UNDO_WINDOW_MS * 2);
    expect(commit).not.toHaveBeenCalled();
  });

  it('undo after the commit ran reports false; flush commits early exactly once', () => {
    vi.useFakeTimers();
    const commit = vi.fn();
    const action = scheduleUndoable(commit);
    action.flush();
    expect(commit).toHaveBeenCalledTimes(1);
    expect(action.undo()).toBe(false);
    vi.advanceTimersByTime(UNDO_WINDOW_MS);
    expect(commit).toHaveBeenCalledTimes(1);
  });
});

describe('createSettleUpFlow', () => {
  const settlement: CrewSettlement = {
    fromUserId: 'me',
    fromName: 'Me',
    toUserId: 'sam',
    toName: 'Sam',
    amountCents: 1250,
    amount: 12.5,
    payeeHandles: { venmo: '@sam', cashapp: '$sam', paypal: null },
  };

  it('shows the payment links without recording a settlement', () => {
    const record = vi.fn().mockResolvedValue('sent');
    const flow = createSettleUpFlow(settlement, record);
    expect(flow.options.map((o) => o.label)).toEqual(['Venmo', 'Cash App']);
    expect(flow.options[0]!.link.app).toContain('amount=12.50');
    expect(record).not.toHaveBeenCalled();
  });

  it('records the exact planned amount only when the user confirms they paid', async () => {
    const record = vi.fn().mockResolvedValue('queued');
    const flow = createSettleUpFlow(settlement, record);
    await expect(flow.confirmPaid()).resolves.toBe('queued');
    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith({ toUserId: 'sam', amount: 12.5 });
  });
});

describe('payOptionsFor currency', () => {
  const settlement: CrewSettlement = {
    fromUserId: 'me',
    fromName: 'Me',
    toUserId: 'sam',
    toName: 'Sam',
    amountCents: 1240,
    amount: 12.4,
    payeeHandles: { venmo: '@sam', cashapp: '$sam', paypal: 'sam' },
  };

  it('offers only PayPal, with the currency code, outside USD', () => {
    const options = payOptionsFor(settlement, 'EUR');
    expect(options.map((o) => o.label)).toEqual(['PayPal']);
    expect(options[0]!.link.web.endsWith('12.40EUR')).toBe(true);
    expect(payOptionsFor(settlement).map((o) => o.label)).toEqual(['Venmo', 'Cash App', 'PayPal']);
  });

  it('createSettleUpFlow passes the currency through', () => {
    const flow = createSettleUpFlow(settlement, vi.fn(), 'EUR');
    expect(flow.options.map((o) => o.label)).toEqual(['PayPal']);
  });
});

describe('exitBalanceNotice', () => {
  const bal = (userId: string, balance: number) => ({ userId, balance });
  const pick = (balances: ReturnType<typeof bal>[], over = {}) =>
    exitBalanceNotice({ balances, userId: 's', name: 'Sam', action: 'leave', ...over });

  it('says nothing when the net balance is zero (a settled-up member owes nothing)', () => {
    // Alex paid 30 split 3 ways; Sam paid Alex 10 back: the server nets Sam to 0.
    expect(pick([bal('a', 0), bal('s', 0), bal('z', 0)])).toBe('');
    expect(pick([bal('a', 0.004)])).toBe('');
    expect(pick([])).toBe('');
  });

  it('names the net amount owed, once, not the gross', () => {
    expect(pick([bal('s', -12.4)])).toBe("Sam still owes $12.40. Leaving forgives this, and the crew's balances change.");
  });

  it('names the net amount the member is owed', () => {
    expect(pick([bal('s', 10)], { action: 'remove' })).toBe(
      "Sam is still owed $10.00. Removing forgives this, and the crew's balances change.",
    );
  });

  it('speaks to the user when the leaver is you, in the crew currency', () => {
    expect(pick([bal('s', -5)], { name: null, currency: 'EUR' })).toBe(
      "You still owe €5.00. Leaving forgives this, and the crew's balances change.",
    );
    expect(pick([bal('s', 2.5)], { name: null })).toBe(
      "You are still owed $2.50. Leaving forgives this, and the crew's balances change.",
    );
  });

  it('delete states the crew-wide outstanding total and that every balance is cleared', () => {
    expect(pick([bal('a', 20), bal('s', -10), bal('z', -10)], { action: 'delete', name: null })).toBe(
      "The crew has $20.00 unsettled. Deleting the crew clears every member's balance.",
    );
    expect(pick([bal('a', 0), bal('s', 0)], { action: 'delete', name: null })).toBe('');
  });
});

describe('deleteCrewConfirmMessage', () => {
  const rest =
    " Its meeting points, polls, packing list, rides, expenses and activity are deleted too. This can't be undone.";

  it('tells a sole member why leaving deletes the crew', () => {
    expect(deleteCrewConfirmMessage('Alpha', 1)).toBe(
      `Delete "Alpha"? You're the only member, so leaving deletes the crew.${rest}`,
    );
  });

  it('says how many members lose the crew', () => {
    expect(deleteCrewConfirmMessage('Alpha', 3)).toBe(`Delete "Alpha" for all 3 members?${rest}`);
  });
});

describe('leaveCrewConfirmMessage', () => {
  it('says picks stay, before the rejoin line', () => {
    const msg = leaveCrewConfirmMessage('Alpha');
    expect(msg).toContain('Your picks and notes stay with you.');
    expect(msg.indexOf('stay with you')).toBeLessThan(msg.indexOf('To rejoin'));
    // Leaving does not change the crew's code, so the old one still works.
    expect(msg).toContain('To rejoin you need an invite code.');
  });
});

describe('payment and expense sentences', () => {
  it('tells the payee what the payer now sees', () => {
    expect(paymentReceiptMessage('Sam', true)).toBe('Thanks. Sam can see you got it.');
    expect(paymentReceiptMessage('Sam', false)).toBe("Sam has been told it hasn't arrived.");
  });

  it('says what happens to balances before a remove or an undo', () => {
    expect(removeExpenseConfirmMessage('Gas', '$60.00')).toBe(
      'Remove "Gas" ($60.00)? Everyone\'s balance is recalculated without it.',
    );
    expect(undoPaymentConfirmMessage('You paid Sam $5.00')).toBe(
      'You paid Sam $5.00. Undo it only if it was recorded by mistake. Balances go back to what they were before.',
    );
  });
});

describe('offline and failed bar copy', () => {
  it('puts the waiting count in the offline sentence', () => {
    expect(offlineBarText(3)).toBe('Offline, 3 changes waiting. They send when you reconnect.');
    expect(offlineBarText(1)).toBe('Offline, 1 change waiting. They send when you reconnect.');
    expect(offlineBarText(0)).toBe('Offline, showing your saved schedule. Picks and crew changes send later.');
  });

  it('keeps the offline state on the failed bar', () => {
    expect(failedBarText(1, false, 4)).toBe("1 change couldn't sync");
    expect(failedBarText(2, true, 3)).toBe("2 changes couldn't sync. You're offline, 3 waiting");
    expect(failedBarText(2, true, 0)).toBe("2 changes couldn't sync. You're offline");
  });

  it('uses a platform-neutral failed row label', () => {
    expect(FAILED_ROW_LABEL).not.toMatch(/tap|—/);
  });

  it('gives a keyboard or screen-reader user at least 15 s to undo', () => {
    expect(UNDO_WINDOW_MS).toBeGreaterThanOrEqual(15_000);
  });
});

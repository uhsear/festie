import { describe, expect, it } from 'vitest';
import type { CrewExpense } from '../types';
import { waitingLeadLine, wordsBeforeAmount } from './moneyWords';

describe('wordsBeforeAmount', () => {
  it.each([
    ['You owe Sam $20.00', '$20.00', 'You owe Sam'],
    ['jordan is settled up', '$0.00', 'jordan is settled up'],
    ['$5 crew owes you $5.00', '$5.00', '$5 crew owes you'],
  ])('%s', (sentence, amount, words) => {
    expect(wordsBeforeAmount(sentence, amount)).toBe(words);
  });
});

describe('waitingLeadLine', () => {
  const pay = (over: Partial<CrewExpense>) =>
    ({ id: 'p1', category: 'settlement', paid_by: 'me', split_with: ['sam'], ...over }) as CrewExpense;
  const line = (rows: CrewExpense[], failed: string[] = []) =>
    waitingLeadLine(rows, failed, [{ userId: 'sam', name: 'Sam' }], 'me');

  it('never says you paid while the payment is only on this device', () => {
    expect(line([pay({}), pay({ id: 'p2', _optimistic: true })])).toEqual({ state: 'pending', text: 'Goes out when you have a signal' });
    expect(line([pay({ id: 'p2', _optimistic: true })], ['p2']).state).toBe('failed');
  });

  it('says that it has not arrived, else that they still have to confirm', () => {
    expect(line([pay({}), pay({ id: 'p2', disputed_at: '2026-07-01T00:00:00Z' })])).toEqual({ state: null, text: "Sam says it hasn't arrived." });
    expect(line([pay({})]).text).toBe('You said you paid. They still have to confirm it.');
  });
});

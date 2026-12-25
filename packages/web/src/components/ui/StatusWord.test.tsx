import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { makeFestivalSet } from '@festie/shared/test-fixtures/festivalSet';
import { getSetStatus } from '@festie/shared/utils';
import { SET_STATUS_WORD, type StatusWordKind } from '@festie/shared/utils/facts';
import StatusWord from './StatusWord';

const word = (kind: StatusWordKind) => {
  const { unmount } = render(<StatusWord kind={kind}>words</StatusWord>);
  const el = screen.getByText('words').parentElement!;
  const found = { ink: el.className, sign: el.querySelector('[aria-hidden="true"]')?.innerHTML ?? null };
  unmount();
  return found;
};

describe('StatusWord', () => {
  it('is amber from 30 minutes before the start, not at 31', () => {
    const set = makeFestivalSet({ date: '2026-06-10', startTime: '20:00', endTime: '21:00' });
    const at = (time: string) => word(SET_STATUS_WORD[getSetStatus(set, new Date(`2026-06-10T${time}:00Z`), [], 'UTC').status]);
    expect(at('19:30').ink).toContain('text-accent-amber');
    expect(at('19:29').ink).not.toContain('text-accent-amber');
  });

  it('gives each state that is not plain text its own shape, so colour is never alone', () => {
    const signs = (['live', 'waiting', 'draft', 'done', 'failed'] as const).map((kind) => word(kind).sign);
    expect(signs).not.toContain(null);
    expect(new Set(signs).size).toBe(5);
    expect(word('later').sign).toBeNull();
  });

  it('takes live from the live tokens and an ended set from the quiet ink', () => {
    expect(word('live').ink).toContain('text-live-text');
    expect(word('live').sign).toContain('bg-live-fill');
    expect(word('over').ink).toContain('text-text-secondary');
  });

  it('stands still and has no ground', () => {
    for (const kind of ['live', 'soon'] as const) {
      const { ink, sign } = word(kind);
      expect(ink).not.toMatch(/\bbg-|rounded/);
      expect(`${ink}${sign}`).not.toMatch(/pulse|animate/);
    }
  });
});

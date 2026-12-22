import { describe, it, expect } from 'vitest';
import { capToasts } from './capToasts';

describe('capToasts', () => {
  const plain = (id: string): { id: string; onUndo?: () => void } => ({ id });
  const undo = (id: string) => ({ ...plain(id), onUndo: () => {} });

  it('evicts the oldest toast beyond three', () => {
    const { list, evicted } = capToasts([plain('a'), plain('b'), plain('c')], plain('d'));
    expect(list.map((t) => t.id)).toEqual(['b', 'c', 'd']);
    expect(evicted).toEqual(['a']);
  });

  it('keeps an unexpired undo toast and evicts a plain one instead', () => {
    const { list, evicted } = capToasts([undo('u'), plain('b'), plain('c')], plain('d'));
    expect(list.map((t) => t.id)).toEqual(['u', 'c', 'd']);
    expect(evicted).toEqual(['b']);
  });

  it('lets undo toasts exceed the cap rather than strand a pending action', () => {
    const { list, evicted } = capToasts([undo('a'), undo('b'), undo('c')], undo('d'));
    expect(list).toHaveLength(4);
    expect(evicted).toEqual([]);
  });
});

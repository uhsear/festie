import { describe, expect, it } from 'vitest';
import { read } from './read-source';

const wrap = read('app/wrap.tsx');

describe('crew wrap album field on Android', () => {
  it('lifts the album-link field above the keyboard with useKeyboardScrollInset', () => {
    expect(wrap).toContain("import { useKeyboardScrollInset } from '../hooks/useKeyboardScrollInset'");
    expect(wrap).toContain('const keyboardInset = useKeyboardScrollInset(scrollRef)');
    expect(wrap).toMatch(/paddingBottom: Math\.max\([^\n]*\) \+ keyboardInset/);
  });
});

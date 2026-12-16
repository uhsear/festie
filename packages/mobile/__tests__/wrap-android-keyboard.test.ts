import { describe, expect, it } from 'vitest';
import { read } from './read-source';

const wrap = read('app/wrap.tsx');

describe('crew wrap album field on Android', () => {
  it('lifts the album-link field above the keyboard with useKeyboardInset', () => {
    expect(wrap).toContain("import { useKeyboardInset } from '../hooks/useKeyboardInset'");
    expect(wrap).toContain('const keyboardInset = useKeyboardInset(');
    expect(wrap).toContain('scrollRef.current?.scrollToEnd()');
    expect(wrap).toMatch(/paddingBottom: Math\.max\([^\n]*\) \+ keyboardInset/);
  });
});

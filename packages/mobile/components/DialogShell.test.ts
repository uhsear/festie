import { describe, expect, it } from 'vitest';
import { read } from '../__tests__/read-source';

describe('DialogShell scrolling', () => {
  it('wraps children in a tap-safe ScrollView only when scroll is set', () => {
    const src = read('components/DialogShell.tsx');
    expect(src).toContain('scroll = false');
    expect(src).toContain('keyboardShouldPersistTaps="handled"');
    expect(src).toContain('bounces={false}');
  });

  it('draws its own card over cardStyle, and a question draws no second host in its window', () => {
    const src = read('components/DialogShell.tsx');
    expect(src).toContain('style={[styles.cap, cardStyle, styles.card]}');
    // A host inside the window of a question would take the question over and close that window.
    expect(src.match(/<AskHost \/>/g)).toHaveLength(1);
    expect(src.slice(src.indexOf('export function AskHost'))).toContain('<DialogWindow');
  });

  it('answers the question that its buttons belong to, which is the shown one', () => {
    const src = read('components/DialogShell.tsx');
    expect(src).toContain('onPress: () => answer(question, b.onPress)');
    expect(src).toContain('<Answers question={shown} />');
    expect(src).toContain('answer(question, question.onDismiss)');
  });

  it('ReauthDialog and the provider variant both scroll', () => {
    const src = read('components/admin/ReauthDialog.tsx');
    expect(src.match(/contentStyle=\{styles\.content\} scroll>/g)).toHaveLength(2);
  });
});

import { describe, expect, it } from 'vitest';
// Source-level guards for the crew poll, ride, meeting point and packing forms. Mobile vitest runs in
// plain node with no RN renderer, so these read the files directly.
import { read } from './read-source';

const between = (src: string, from: string, to: string) => src.slice(src.indexOf(from), src.indexOf(to, src.indexOf(from)));

describe('number keyboards', () => {
  const field = read('components/TextField.tsx');

  it('default to a done key, which makes iOS draw a bar that closes the pad', () => {
    expect(field).toContain("const numberPad = keyboardType === 'number-pad' || keyboardType === 'decimal-pad';");
    expect(field).toContain('keyboardType={keyboardType}');
  });

  it('keep a return key the caller sets', () => {
    expect(field).toContain("returnKeyType={returnKeyType ?? (numberPad ? 'done' : undefined)}");
  });

  it('move on from Open seats to Leaving from', () => {
    const src = read('components/CrewRides.tsx');
    expect(src).toMatch(/keyboardType="number-pad"[\s\S]{0,200}returnKeyType="next"\s+blurOnSubmit=\{false\}\s+onSubmitEditing=\{\(\) => departFromRef\.current\?\.focus\(\)\}/);
    expect(src).toContain('inputRef={departFromRef}');
  });
});

describe('new poll form', () => {
  const src = read('components/CrewPolls.tsx');
  const choose = between(src, 'const chooseKind =', '\n  };');
  const where = between(src, 'const startMeetWhere =', '\n  };');

  it('has one create button, which opens a poll of your own', () => {
    expect(src.match(/<Button[^>]*?icon="add"/g)).toHaveLength(1);
    expect(src).toContain("onPress={() => setKind('own')}");
  });

  it('keeps the kind in the snapshot that a failed create restores', () => {
    expect(between(src, 'const formSnapshot =', '\n')).toContain(' kind,');
    expect(between(src, 'const restoreForm =', '\n  };')).toContain('setKind(f.kind);');
    expect(between(src, 'const reset =', '\n  };')).toContain('setKind(null);');
  });

  it('offers Which set only while a set can be chosen, and falls back to your own poll', () => {
    expect(src).toContain('const canPickSet = !crewFestival || slots.length > 0;');
    expect(src).toContain("const shownKind = kind === 'set' && !canPickSet ? 'own' : kind;");
    expect(src).toContain("POLL_KINDS.filter((k) => k.id !== 'set' || canPickSet)");
  });

  it('clears only generated text on a change of kind', () => {
    expect(choose).toContain('const typedQuestion = question === autoQuestion ? \'\' : question;');
    expect(choose).toContain('const typed = options.filter((o) => !autoOptions.includes(o));');
    for (const reset of ['setMeetHint(false);', 'setSlotKey(null);', 'setPicked({});', "if (endChoice === 'setStart') setEndChoice('none');"]) {
      expect(choose).toContain(reset);
    }
  });

  it('never writes the Where to meet template over typed text', () => {
    expect(where).toContain('if (!typedQuestion.trim()) {');
    expect(where).toContain("setAutoQuestion('Meet where?');");
    expect(where).toContain('if (typed.some((o) => o.trim())) return;');
  });

  it('labels each option once', () => {
    expect(src).not.toMatch(/>\{`Option \$\{i \+ 1\}`\}</);
    expect(src).toContain('accessibilityLabel={`Poll option ${i + 1}`}');
  });
});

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

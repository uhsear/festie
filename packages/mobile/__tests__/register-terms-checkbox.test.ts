import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';

const src = readFileSync(join(__dirname, '..', 'app/(auth)/register.tsx'), 'utf8');

describe('register terms checkbox', () => {
  it('checkbox and the sentence text toggle terms', () => {
    expect(src).toContain('<Text style={styles.tosText} onPress={toggleTos}>');
    expect(src.split('onPress={toggleTos}').length - 1).toBeGreaterThanOrEqual(2);
  });
  it('tosCheckbox style has a minimum target height', () => {
    expect(src).toMatch(/tosCheckbox: \{[^}]*minHeight/);
  });
});

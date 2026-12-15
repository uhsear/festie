import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';

const src = readFileSync(join(__dirname, '..', 'components/DobTermsFields.tsx'), 'utf8');

describe('shared terms checkbox (register and complete-signup)', () => {
  it('checkbox and the sentence text toggle terms', () => {
    expect(src).toContain('<Text style={styles.tosText} onPress={onToggleTos}>');
    expect(src.split('onPress={onToggleTos}').length - 1).toBeGreaterThanOrEqual(2);
  });
  it('tosCheckbox style has a minimum target height', () => {
    expect(src).toMatch(/tosCheckbox: \{[^}]*minHeight/);
  });
});

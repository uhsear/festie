import { describe, it, expect } from 'vitest';
import { inputClass, primaryButton, secondaryButton } from './lineupImportShared';

describe('lineup import controls', () => {
  it('give every control a 44px target', () => {
    for (const cls of [primaryButton, secondaryButton, inputClass]) expect(cls).toContain('min-h-11');
  });
});

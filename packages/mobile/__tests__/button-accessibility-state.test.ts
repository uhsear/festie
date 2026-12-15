import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';

// Mobile tests run in node with no react-native renderer, so guard the source.
describe('r4-152 Button accessibilityState', () => {
  const src = readFileSync(join(__dirname, '..', 'components/Button.tsx'), 'utf8');
  it('merges a caller accessibilityState instead of overwriting it', () => {
    expect(src).toContain('accessibilityState={{ ...rest.accessibilityState, disabled, busy: loading }}');
  });
});

describe('r4-155 RatingButtons name', () => {
  const src = readFileSync(join(__dirname, '..', 'components/RatingButtons.tsx'), 'utf8');
  it('names the group for its artist and drops the per-row hint when the caption is hidden', () => {
    expect(src).toContain('`Rate ${name}`');
    expect(src).toContain('accessibilityHint={showCaption ?');
  });
});

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';

const preview = readFileSync(join(__dirname, '..', 'app', 'admin', 'festival-preview.tsx'), 'utf8');
const pane = readFileSync(
  join(__dirname, '..', 'components', 'admin', 'festival-map', 'MapAuthoringPane.tsx'),
  'utf8',
);

describe('admin festival preview', () => {
  it('renders the announced lineup with cancelled state, as web does', () => {
    expect(preview).toContain('preview.lineup');
    expect(preview).toContain("'Cancelled'");
  });
  it('styles warnings with the warning token', () => expect(preview).toContain('t.colors.status.warning'));
});

describe('map authoring armed hint', () => {
  it('is announced to screen readers and may wrap to two lines', () => {
    expect(pane).toContain('accessibilityRole="alert"');
    expect(pane).toContain('announceForAccessibility');
    expect(pane).toContain('numberOfLines={2}');
  });
  it('uses US spelling', () => expect(pane).not.toContain('centre'));
});

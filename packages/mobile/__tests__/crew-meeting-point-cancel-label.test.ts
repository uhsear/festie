import { describe, expect, it } from 'vitest';
import { read } from './read-source';

describe('meeting point form close button', () => {
  it('labels the close button for editing when editing an existing point', () => {
    const src = read('components/CrewMeetingPoints.tsx');
    expect(src).toContain('Cancel editing meeting point');
    expect(src).not.toContain('accessibilityLabel="Cancel new meeting point"');
  });
});

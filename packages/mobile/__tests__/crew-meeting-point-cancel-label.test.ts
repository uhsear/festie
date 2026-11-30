import { describe, expect, it } from 'vitest';
import { read } from './read-source';

describe('meeting point form close button', () => {
  it('labels the close button for editing when editing an existing point', () => {
    const src = read('components/CrewMeetingPoints.tsx');
    expect(src).toContain("editingId ? 'Cancel editing meeting point' : 'Cancel new meeting point'");
  });
});

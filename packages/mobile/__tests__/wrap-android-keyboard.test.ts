import { describe, expect, it } from 'vitest';
import { read } from './read-source';

const find = read('components/crew/CrewFindTab.tsx');

describe('crew album field on Android', () => {
  it('lifts the album-link field above the keyboard with useKeyboardScrollInset', () => {
    expect(find).toContain("import { useKeyboardScrollInset } from '../../hooks/useKeyboardScrollInset'");
    expect(find).toContain('const keyboardInset = useKeyboardScrollInset(scrollRef)');
    expect(find).toContain('<View style={{ height: keyboardInset }} />');
  });

  it('the wrap has no album form, only the open button', () => {
    expect(read('app/wrap.tsx')).not.toContain('CrewPhotoLink');
  });
});

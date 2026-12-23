import { describe, it, expect } from 'vitest';
import { read } from './read-source';


describe('t11 crew member actions are labelled', () => {
  it('the member menu holds both owner actions as text, named for the member', () => {
    const sheet = read('components/crew/MemberSafetySheet.tsx');
    for (const action of ['Make owner', 'Remove from crew']) {
      expect(sheet).toContain(`>${action}</Text>`);
      expect(sheet).toContain('accessibilityLabel={`' + action + ' ${displayName}`}');
    }
    const src = read('app/(tabs)/crew.tsx');
    expect(src).not.toContain('>Manage</Text>');
    expect(src).not.toContain('accessibilityLabel={`Manage ');
    expect(src).not.toContain('name="swap-horizontal"');
    expect(src).not.toContain('name="person-remove-outline"');
  });
});

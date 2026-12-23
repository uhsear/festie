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

  it.each([
    ['handleKick', 'await kickMember('],
    ['handleTransfer', 'await transferOwnership('],
  ])('%s closes the menu only after the store call succeeds', (handler, call) => {
    const src = read('app/(tabs)/crew.tsx');
    const body = src.slice(src.indexOf(`const ${handler} = `));
    const [attempt, failure] = body.slice(body.indexOf('try {'), body.indexOf('cancelable: true')).split('} catch');
    expect(attempt).toContain(call);
    expect(attempt!.indexOf('onDone?.()')).toBeGreaterThan(attempt!.indexOf(call));
    expect(failure).toContain('reportFailure(');
    expect(failure).not.toContain('onDone');
  });
});

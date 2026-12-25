import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CrewSectionPlaceholder from '../components/CrewSectionPlaceholder';
import RowActions from '../components/RowActions';

const h = vi.hoisted(() => {
  const token: object = new Proxy({}, { get: (_, key) => (key === Symbol.toPrimitive ? () => 40 : token) });
  return { open: false, token };
});

// No React renderer in this node harness: each call of a component is one render.
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useState: () => [h.open, (next: boolean) => { h.open = next; }],
}));
vi.mock('react-native', () => ({ ActionSheetIOS: {}, Platform: { OS: 'android' }, ScrollView: 'ScrollView', View: 'View' }));
vi.mock('../hooks/useTokens', () => ({ makeStyles: () => () => h.token, useTokens: () => h.token }));
vi.mock('../components/AppPressable', () => ({ default: 'AppPressable' }));
vi.mock('../components/LoadErrorState', () => ({ default: 'LoadErrorState' }));
vi.mock('../components/Row', () => ({ default: 'Row' }));
vi.mock('../components/SheetShell', () => ({ default: 'SheetShell' }));
vi.mock('../components/Sign', () => ({ default: 'Sign' }));
vi.mock('../components/Skeleton', () => ({ Skeleton: 'Skeleton', SkeletonGroup: 'SkeletonGroup' }));

type Element = ReactElement<Record<string, unknown>>;
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!node || typeof node !== 'object' || !('props' in node)) return [];
  const element = node as Element;
  return [element, ...elements(element.props.children)];
}

beforeEach(() => { h.open = false; });

describe('the row menu on Android', () => {
  it('opens, closes on a pick and hands the pick over', () => {
    const picked: string[] = [];
    const actions = [{ key: 'edit', label: 'Edit' }, { key: 'remove', label: 'Remove', destructive: true }];
    const all = () => elements(RowActions({ name: 'Gas', actions, onSelect: (key) => picked.push(key) }));
    const press = (match: (e: Element) => boolean) => (all().find(match)!.props.onPress as () => void)();
    const sheet = () => all().find(({ type }) => (type as unknown) === 'SheetShell')!.props;
    for (const { key, label } of actions) {
      press(({ props }) => props.accessibilityLabel === 'More actions for Gas');
      expect(sheet().visible).toBe(true);
      press(({ props }) => props.name === label);
      expect(sheet().visible).toBe(false);
      expect(picked.at(-1)).toBe(key);
    }
    expect(picked).toEqual(['edit', 'remove']);
  });
});

describe('the loading rows of a crew section', () => {
  it('tell a screen reader what is loading', () => {
    const [group] = elements(CrewSectionPlaceholder({ status: 'loading', noun: 'expenses', onRetry: () => {} }));
    expect(group!.props).toMatchObject({ accessible: true, accessibilityRole: 'progressbar', accessibilityLabel: 'Loading expenses' });
  });
});

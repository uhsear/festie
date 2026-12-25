import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CrewExpense, CrewMember, CrewSettlement } from '@festie/shared/types';
import CrewExpenses from '../components/CrewExpenses';

const h = vi.hoisted(() => {
  const state: Record<string, unknown> = {};
  // A token knows its own path, so a style tells which colour it uses. As a number, any token reads as 16.
  const token = (path: string): object =>
    new Proxy({}, { get: (_, key) => (key === Symbol.toPrimitive ? (hint: string) => (hint === 'string' ? path : 16) : token(`${path}.${String(key)}`)) });
  return {
    state,
    tokens: token('t'),
    readOnly: false,
    picked: null as string | null,
    canOpenURL: vi.fn(async (_url: string) => true),
    openURL: vi.fn(async (_url: string) => undefined),
    ask: vi.fn(),
    store: Object.assign((selector: (s: Record<string, unknown>) => unknown) => selector(state), { getState: () => state }),
  };
});

vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useEffect: () => {},
  useMemo: (make: () => unknown) => make(),
  useRef: (initial: unknown) => ({ current: initial }),
  // Only the settle-up switch starts as null: nobody has picked a view yet.
  useState: (initial: unknown) => [initial === null ? h.picked : initial, () => {}],
}));
vi.mock('react-native', () => ({
  AccessibilityInfo: { announceForAccessibility: () => {} },
  Linking: { canOpenURL: h.canOpenURL, openURL: h.openURL },
  Platform: { OS: 'ios' },
  ScrollView: 'ScrollView',
  Text: 'Text',
  View: 'View',
}));
vi.mock('react-native-reanimated', () => ({ default: { View: 'Animated.View' }, FadeIn: { duration: () => undefined } }));
vi.mock('@festie/shared/stores', () => ({ useCrewStore: h.store, useFestivalStore: h.store, useUIStore: h.store }));
vi.mock('@festie/shared/hooks', () => ({ useCrewDaysIndex: () => null, useFestivalReadOnly: () => h.readOnly }));
vi.mock('@festie/shared/hooks/useKeptState', () => ({ useKeptState: (_key: string, initial: () => unknown) => [initial(), () => {}] }));
vi.mock('@festie/shared/services', () => ({ mapErrorToUserMessage: () => '' }));
vi.mock('../hooks/useTokens', () => ({
  MAX_FONT_SCALE: 1.4,
  makeStyles: (make: (t: object) => object) => () => make(h.tokens),
  typeScaleCap: () => 1,
  typeStyle: () => ({}),
  useLargeText: () => false,
  useTokens: () => h.tokens,
}));
vi.mock('../hooks/useHaptics', () => ({ useHaptics: () => ({}) }));
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => true }));
vi.mock('../lib/ask', () => ({ ask: h.ask, MODAL_LEAVE_MS: 0 }));
vi.mock('../components/AppPressable', () => ({ default: 'AppPressable' }));
vi.mock('../components/Avatar', () => ({ default: 'Avatar' }));
vi.mock('../components/Button', () => ({ default: 'Button' }));
vi.mock('../components/CrewSectionPlaceholder', () => ({ default: 'CrewSectionPlaceholder' }));
vi.mock('../components/CrewSyncMarker', () => ({ default: 'CrewSyncMarker' }));
vi.mock('../components/QuietFact', () => ({ default: 'QuietFact' }));
vi.mock('../components/Row', () => ({ default: 'Row' }));
vi.mock('../components/SectionLabel', () => ({ default: 'SectionLabel' }));
vi.mock('../components/SheetShell', () => ({ default: 'SheetShell' }));
vi.mock('../components/Sign', () => ({ default: 'Sign' }));
vi.mock('../components/StatusWord', () => ({ default: 'StatusWord' }));
vi.mock('../components/TextField', () => ({ default: 'TextField' }));
vi.mock('../components/crew/CrewColumns', () => ({ default: 'CrewColumns' }));
vi.mock('../components/crew/CrewFormSheet', () => ({ default: 'CrewFormSheet' }));
vi.mock('../components/crew/CrewLead', () => ({ default: 'CrewLead' }));
vi.mock('../components/crew/styles', () => ({ useStyles: () => h.tokens }));

type Element = ReactElement<Record<string, unknown>>;

/** Every host element that the node draws, in order. The form of a closed sheet does not count. */
function drawn(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(drawn);
  if (!node || typeof node !== 'object' || !('props' in node)) return [];
  const element = node as Element;
  if (typeof element.type === 'function') return drawn((element.type as (props: unknown) => unknown)(element.props));
  if (element.type === 'CrewFormSheet' || element.type === 'SheetShell') return [];
  return [element, ...Object.values(element.props).flatMap(drawn)];
}
const words = (node: unknown): string =>
  typeof node === 'string' || typeof node === 'number'
    ? String(node)
    : Array.isArray(node)
      ? node.map(words).join('')
      : node && typeof node === 'object' && 'props' in node
        ? words((node as Element).props.children)
        : '';

const members = [
  { userId: 'me', name: 'Me' },
  { userId: 'sam', name: 'Sam' },
  { userId: 'kai', name: 'Kai' },
] as CrewMember[];
const owe = (toUserId: string, toName: string, amountCents: number, payeeHandles = {}) =>
  ({ fromUserId: 'me', fromName: 'Me', toUserId, toName, amountCents, amount: amountCents / 100, payeeHandles }) as CrewSettlement;
const row = (over: Partial<CrewExpense>) =>
  ({
    id: 'e1',
    crew_id: 'c1',
    paid_by: 'sam',
    created_by: 'sam',
    description: 'Gas',
    amount: 40,
    split_with: ['me', 'sam'],
    category: 'other',
    created_at: '2026-07-01T00:00:00Z',
    ...over,
  }) as CrewExpense;
const paidSam = row({ id: 'p1', paid_by: 'me', amount: 20, split_with: ['sam'], category: 'settlement' });

function tab(...settlements: CrewSettlement[]) {
  h.state.settlements = settlements;
  h.state.expenseBalances = [
    { userId: 'me', username: 'Me', balance: -settlements.reduce((sum, s) => sum + s.amount, 0) },
    ...members.slice(1).map((m) => ({ userId: m.userId, username: m.name, balance: settlements.find((s) => s.toUserId === m.userId)?.amount ?? 0 })),
  ];
  const all = drawn(CrewExpenses({ crewId: 'c1', members, currentUserId: 'me' }));
  const lead = all.find(({ type }) => String(type) === 'CrewLead')!;
  const buttons = (within: unknown = all) => (within === all ? all : drawn(within)).filter(({ type }) => String(type) === 'Button').map(({ props }) => props);
  return { all, lead: lead.props, leadButtons: () => buttons(lead.props.actions), buttons };
}
const filled = (props: Record<string, unknown>) => props.variant === undefined || props.variant === 'primary';
const press = (props: Record<string, unknown> | undefined) => (props!.onPress as () => void)();

beforeEach(() => {
  h.readOnly = false;
  h.picked = null;
  for (const mock of [h.canOpenURL, h.openURL, h.ask]) mock.mockClear();
  Object.assign(h.state, {
    expenses: [row({})],
    unsentPayments: [],
    failedSync: [],
    sectionStatus: { expenses: 'loaded' },
    remindedOn: {},
    expenseCurrency: 'USD',
    activeCrew: { name: 'Night Owls', owner: 'sam' },
    days: [],
  });
});

describe('what leads Money on the phone', () => {
  it('pays one person with their first pay link, and draws the other ways quieter', async () => {
    const { lead, leadButtons, buttons } = tab(owe('sam', 'Sam', 2000, { venmo: 'sam-pays', cashapp: 'sampays' }));
    expect([lead.title, lead.figure]).toEqual(['You owe Sam', '$20.00']);
    const names = leadButtons().map((b) => b.accessibilityLabel);
    expect(names).toEqual(['Pay with Venmo: Sam', "I've paid Sam", 'Pay with Cash App: Sam']);
    expect(leadButtons().map(filled)).toEqual([true, false, false]);
    press(leadButtons()[0]);
    await vi.waitFor(() => expect(h.openURL).toHaveBeenCalledTimes(1));
    expect(h.openURL.mock.calls[0]![0]).toMatch(/venmo.*20\.00/);
    // Paying records nothing by itself, and the row of that person has no second set of buttons.
    expect(h.ask).not.toHaveBeenCalled();
    expect(buttons().filter((b) => b.label === "I've paid")).toHaveLength(1);
  });

  it('makes "I\'ve paid" the filled button without a pay name, and asks before it records', () => {
    const { lead, leadButtons } = tab(owe('sam', 'Sam', 2000));
    expect(leadButtons().map((b) => [b.label, filled(b)])).toEqual([["I've paid", true]]);
    expect(drawn(lead.facts).map(words)).toContain('They have not added a payment name. Pay them directly, then tell Festie.');
    press(leadButtons()[0]);
    expect(h.ask).toHaveBeenCalledWith('Record payment', expect.stringContaining('$20.00'), expect.anything(), expect.anything());
  });

  it('shows the sum without a button for two people, and each row has its own buttons', () => {
    const { lead, buttons } = tab(owe('sam', 'Sam', 2000, { venmo: 'sam-pays' }), owe('kai', 'Kai', 1250));
    expect([lead.title, lead.figure, lead.actions]).toEqual(['You owe', '$32.50', undefined]);
    expect(buttons().map((b) => b.accessibilityLabel)).toEqual([
      'Pay with Venmo: Sam',
      "I've paid Sam. Record the payment",
      "I've paid Kai. Record the payment",
      'Add expense',
    ]);
    expect(buttons().filter(filled)).toEqual([]);
  });

  it('has no button while my payment waits, and says what it waits for', () => {
    const line = () => drawn(tab(owe('sam', 'Sam', 2000)).lead.facts).map(words);
    h.state.unsentPayments = [{ ...paidSam, _optimistic: true }];
    expect(tab(owe('sam', 'Sam', 2000)).lead.actions).toBeUndefined();
    expect(line()).toContain('Goes out when you have a signal');
    h.state.failedSync = [{ clientId: 'p1' }];
    expect(line()).not.toContain('Goes out when you have a signal');

    Object.assign(h.state, { unsentPayments: [], failedSync: [], expenses: [paidSam] });
    const { lead } = tab();
    expect([lead.title, lead.figure, lead.actions]).toEqual(['You owe Sam', '$20.00', undefined]);
    expect(drawn(lead.facts).map(words)).toContain('You said you paid. They still have to confirm it.');
  });

  it('draws a payment that waits as waiting, and turns off its button in the list', () => {
    h.state.unsentPayments = [{ ...paidSam, _optimistic: true }];
    h.picked = 'fewest';
    const { all, buttons } = tab(owe('sam', 'Sam', 2000));
    const waiting = all.filter(({ type, props }) => String(type) === 'Row' && props.waiting);
    expect(waiting.map(({ props }) => props.second)).toEqual(['Goes out when you have a signal']);
    expect(buttons().find((b) => b.label === "I've paid")?.disabled).toBe(true);
    expect(buttons().some((b) => b.label === 'Undo payment')).toBe(false);
  });

  it('offers Add expense once: in the lead when nothing is owed, else beside the list', () => {
    const even = tab();
    expect([even.lead.figure, even.leadButtons().map((b) => b.label)]).toEqual(['All settled up', ['Add expense']]);
    expect(even.buttons().filter((b) => b.label === 'Add expense')).toHaveLength(1);
    const owing = tab(owe('sam', 'Sam', 2000));
    expect(owing.buttons().filter((b) => b.label === 'Add expense').map(filled)).toEqual([false]);
  });

  it('draws every amount in the text colour', () => {
    h.state.expenses = [row({}), paidSam, row({ id: 'p2', amount: 5, split_with: ['me'], category: 'settlement' })];
    for (const view of ['fewest', 'everyone']) {
      h.picked = view;
      const amounts = tab(owe('sam', 'Sam', 2000), owe('kai', 'Kai', 1250)).all.filter(
        ({ type, props }) => String(type) === 'Text' && /^\$[\d.,]+$/.test(words(props.children)),
      );
      expect(amounts.length).toBeGreaterThan(4);
      for (const { props } of amounts) expect(String((props.style as { color: unknown }).color)).toBe('t.colors.text.primary');
    }
  });

  it('has no button at all in a finished festival', () => {
    h.readOnly = true;
    h.state.expenses = [row({}), paidSam, row({ id: 'p2', amount: 5, split_with: ['me'], category: 'settlement' })];
    for (const view of ['fewest', 'everyone']) {
      h.picked = view;
      const { all, lead, buttons } = tab(owe('kai', 'Kai', 1250, { venmo: 'kai-pays' }));
      expect(lead.actions).toBeUndefined();
      expect(buttons()).toEqual([]);
      expect(all.filter(({ type, props }) => String(type) === 'Row' && props.onPress)).toEqual([]);
    }
  });

  it('says nothing about being settled before the first load', () => {
    Object.assign(h.state, { expenses: [], sectionStatus: { expenses: 'loading' } });
    const all = drawn(CrewExpenses({ crewId: 'c1', members, currentUserId: 'me' }));
    expect(all.some(({ type }) => String(type) === 'CrewLead')).toBe(false);
  });
});

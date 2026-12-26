import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CrewExpense, CrewMember, CrewSettlement } from '@festie/shared/types';
import CrewExpenses from '../components/CrewExpenses';
import { MODAL_LEAVE_MS } from '../lib/ask';

const h = vi.hoisted(() => {
  const state: Record<string, unknown> = {};
  // A token knows its own path, so a style tells which colour it uses. As a number, any token reads as 16.
  const token = (path: string): object =>
    new Proxy({}, { get: (_, key) => (key === Symbol.toPrimitive ? (hint: string) => (hint === 'string' ? path : 16) : token(`${path}.${String(key)}`)) });
  return {
    state,
    tokens: token('t'),
    readOnly: false,
    os: 'ios',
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
  Platform: {
    get OS() {
      return h.os;
    },
  },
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
vi.mock('../hooks/useHaptics', () => ({ useHaptics: () => ({ warning: () => {} }) }));
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => true }));
vi.mock('../lib/ask', async (original) => ({ ...(await original<typeof import('../lib/ask')>()), ask: h.ask }));
vi.mock('../components/AppPressable', () => ({ default: 'AppPressable' }));
vi.mock('../components/Avatar', () => ({ default: 'Avatar' }));
vi.mock('../components/Button', () => ({ default: 'Button' }));
vi.mock('../components/CrewSectionPlaceholder', () => ({ default: 'CrewSectionPlaceholder' }));
vi.mock('../components/CrewSyncMarker', () => ({ default: 'CrewSyncMarker' }));
vi.mock('../components/QuietFact', () => ({ default: 'QuietFact' }));
vi.mock('../components/Row', () => ({ default: 'Row' }));
vi.mock('../components/SectionLabel', () => ({ default: 'SectionLabel' }));
vi.mock('../components/SegmentedControl', () => ({ default: 'SegmentedControl' }));
vi.mock('../components/SheetShell', () => ({ default: 'SheetShell' }));
vi.mock('../components/Sign', () => ({ default: 'Sign' }));
vi.mock('../components/StatusWord', () => ({ default: 'StatusWord' }));
vi.mock('../components/TextField', () => ({ default: 'TextField' }));
vi.mock('../components/crew/CrewColumns', () => ({ default: 'CrewColumns' }));
vi.mock('../components/crew/CrewFormSheet', () => ({ default: 'CrewFormSheet' }));
vi.mock('../components/crew/CrewLead', () => ({ default: 'CrewLead' }));
vi.mock('../components/crew/styles', () => ({ useStyles: () => h.tokens }));

type Element = ReactElement<Record<string, unknown>>;

/** Every host element that the node draws, in order. What a closed sheet holds counts only with `sheets`. */
function drawn(node: unknown, sheets = false): Element[] {
  if (Array.isArray(node)) return node.flatMap((n) => drawn(n, sheets));
  if (!node || typeof node !== 'object' || !('props' in node)) return [];
  const element = node as Element;
  if (typeof element.type === 'function') return drawn((element.type as (props: unknown) => unknown)(element.props), sheets);
  if (!sheets && (element.type === 'CrewFormSheet' || element.type === 'SheetShell')) return [];
  return [element, ...Object.values(element.props).flatMap((n) => drawn(n, sheets))];
}
const typed = (all: Element[], type: string) => all.filter((e) => String(e.type) === type).map(({ props }) => props);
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
  h.os = 'ios';
  h.picked = null;
  for (const mock of [h.canOpenURL, h.openURL, h.ask]) mock.mockClear();
  Object.assign(h.state, {
    expenses: [row({})],
    expenseBalances: [],
    settlements: [],
    leftBalances: [],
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
    // The list opens on the balances. The rows that could repeat the buttons stand in the other view.
    h.picked = 'fewest';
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

  it('says below the sums whose balance is still in them after they left', () => {
    h.state.leftBalances = [{ userId: 'ben', username: 'Ben', balance: -1 }];
    const said = typed(tab().all, 'Text').map((props) => words(props.children));
    expect(said).toContain('Ben left and still owed $1.00. The people who shared those costs now share it.');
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

  describe('in a euro crew with the list there', () => {
    // Everything on the screen with its closed sheets, as text.
    const said = (all: Element[]) =>
      all.flatMap(({ props }) => [words(props.children), ...Object.values(props).filter((v) => typeof v === 'string')]).join('\n');
    const toMe = row({ id: 'p2', amount: 5, split_with: ['me'], category: 'settlement' });
    const withoutPlan = (status: string, expenses = [row({}), toMe]) => {
      // The store says USD until it reads a plan.
      Object.assign(h.state, { sectionStatus: { expenses: status }, expenses });
      return drawn(CrewExpenses({ crewId: 'c1', members, currentUserId: 'me' }), true);
    };
    const parts = (all: Element[]) => typed(all, 'CrewSectionPlaceholder');

    it.each(['idle', 'loading', 'error'])('shows no amount and no form while the plan is %s and none is saved', (status) => {
      const all = withoutPlan(status);
      expect(said(all)).not.toMatch(/[$€\d]|USD/);
      for (const type of ['CrewLead', 'Row', 'Button', 'CrewFormSheet']) expect(typed(all, type)).toEqual([]);
      expect(parts(all).map((p) => p.status)).toEqual([status]);
    });

    it('says why with the words of the web when the plan failed, and Try again starts the same load', () => {
      const load = vi.fn(async () => {});
      h.state.loadExpenses = load;
      const [failed] = parts(withoutPlan('error'));
      expect([failed!.noun, failed!.message]).toEqual([
        'the crew currency',
        'Amounts stay hidden until we know which currency this crew uses.',
      ]);
      (failed!.onRetry as () => void)();
      expect(load.mock.calls).toEqual([['c1']]);
      // With no rows either, the whole load failed.
      expect(parts(withoutPlan('error', [])).map(({ noun, message }) => [noun, message])).toEqual([['expenses', undefined]]);
    });

    it.each(['idle', 'loading', 'error'])('shows it all in euros while the plan is %s and an older one is saved', (status) => {
      Object.assign(h.state, { sectionStatus: { expenses: status }, expenses: [row({}), toMe], expenseCurrency: 'EUR' });
      const { all, lead } = tab(owe('kai', 'Kai', 1250));
      expect([lead.title, lead.figure]).toEqual(['You owe Kai', '€12.50']);
      for (const text of ['€40.00', '€5.00', 'To confirm']) expect(said(all)).toContain(text);
      expect(said(all)).not.toContain('$');
      expect(parts(all)).toEqual([]);
    });
  });

  it('leads with the saved plan when a start without signal cannot load a new one', () => {
    h.state.sectionStatus = { expenses: 'error' };
    expect(tab(owe('sam', 'Sam', 2000)).lead.title).toBe('You owe Sam');
    expect(tab().lead.figure).toBe('All settled up');
  });
});

describe('the switches of Money on the phone', () => {
  const switches = () => typed(tab(owe('sam', 'Sam', 2000)).all, 'SegmentedControl');
  const names = (props: Record<string, unknown>) =>
    (props.options as { value: string; label: string; a11yLabel?: string }[]).map((o) => [o.value, o.label, o.a11yLabel ?? o.label]);

  it('are the control of the kit, with the words of the web', () => {
    h.state.expenses = [row({}), row({ id: 'e2', planned: true })];
    const [settle, filter, ...more] = switches();
    expect(more).toEqual([]);
    expect([settle!.accessibilityLabel, settle!.value]).toEqual(['Settle-up view', 'everyone']);
    expect(names(settle!)).toEqual([
      ['fewest', 'Fewest payments', 'Fewest payments'],
      ['everyone', 'Everyone', "Everyone's balance"],
    ]);
    expect([filter!.accessibilityLabel, filter!.value]).toEqual(['Filter expenses', 'actual']);
    expect(names(filter!).map(([, label]) => label)).toEqual(['Spent', 'Planned', 'All']);
    // Words that do not fit beside each other wrap, and no heading stands twice.
    for (const one of [settle!, filter!]) expect([one.wrap, one.showHeading]).toEqual([true, false]);
  });

  it('leave the filter out while nothing is planned', () => {
    expect(switches().map((s) => s.accessibilityLabel)).toEqual(['Settle-up view']);
  });
});

describe('the expenses on the phone', () => {
  const everything = (over: Partial<CrewExpense> = {}) => {
    h.state.expenses = [row(over)];
    h.state.settlements = [];
    h.state.expenseBalances = [];
    return drawn(CrewExpenses({ crewId: 'c1', members, currentUserId: 'me' }), true);
  };
  const acts = (over?: Partial<CrewExpense>) =>
    typed(everything(over), 'Row').filter(({ name }) => name === 'Edit' || name === 'Remove');

  it('draws an expense that waits for signal as waiting, and it does not open', () => {
    const [gas] = typed(everything({ _optimistic: true } as Partial<CrewExpense>), 'Row').filter(({ name }) => name === 'Gas');
    expect([gas!.waiting, gas!.onPress]).toEqual([true, undefined]);
    expect(drawn(gas!.second).map(words)).toContain('Goes out when you have a signal');
    const [sent] = typed(everything(), 'Row').filter(({ name }) => name === 'Gas');
    expect([sent!.waiting, typeof sent!.onPress]).toEqual([false, 'function']);
  });

  it('does not open an expense that the server has not answered, so nobody can edit it', () => {
    const all = everything({ _inFlight: true } as Partial<CrewExpense>);
    const [gas] = typed(all, 'Row').filter(({ name }) => name === 'Gas');
    expect([gas!.waiting, gas!.onPress]).toEqual([false, undefined]);
    // Edit stands only in the sheet that a tap on the row opens, and that sheet stays closed.
    expect(typed(all, 'SheetShell').filter(({ title }) => title === 'Gas').map(({ visible }) => visible)).toEqual([false]);
  });

  it('offers Remove to the payer, the adder and the owner only', () => {
    const names = (over?: Partial<CrewExpense>) => acts(over).map(({ name }) => name);
    expect(names()).toEqual(['Edit']);
    expect(names({ paid_by: 'me' })).toEqual(['Edit', 'Remove']);
    expect(names({ created_by: 'me' })).toEqual(['Edit', 'Remove']);
    h.state.activeCrew = { name: 'Night Owls', owner: 'me' };
    expect(names()).toEqual(['Edit', 'Remove']);
  });

  it('lets only the owner change an old currency, and says to the rest what it is', () => {
    h.state.expenseCurrency = 'EUR';
    const change = (all: Element[]) => typed(all, 'Button').filter((b) => String(b.accessibilityLabel).startsWith('Change currency'));
    const seen = everything();
    expect(change(seen)).toEqual([]);
    expect(typed(seen, 'Text').map(({ children }) => words(children))).toContain('Amounts in EUR');
    h.state.activeCrew = { name: 'Night Owls', owner: 'me' };
    expect(change(everything())).toHaveLength(1);
  });

  it.each([
    ['ios', 'waits until the sheet has left, because iOS shows no second one meanwhile'],
    ['android', 'answers at once'],
  ])('a tap on Remove in the sheet on %s %s', (os) => {
    vi.useFakeTimers();
    try {
      h.os = os;
      press(acts({ paid_by: 'me' }).find(({ name }) => name === 'Remove'));
      expect(h.ask).toHaveBeenCalledTimes(os === 'ios' ? 0 : 1);
      vi.advanceTimersByTime(MODAL_LEAVE_MS - 1);
      expect(h.ask).toHaveBeenCalledTimes(os === 'ios' ? 0 : 1);
      vi.advanceTimersByTime(1);
      expect(h.ask).toHaveBeenCalledWith('Remove expense', expect.stringContaining('Gas'), expect.anything(), expect.anything());
      expect(h.ask).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks in the form in the same order as the web: who paid stands before the kind', () => {
    const asked = ['Amount (USD)', 'Description', 'Paid by you', 'Kind', 'Split between everyone (3)', 'Planned expense'];
    const texts = typed(everything(), 'Text').map(({ children }) => words(children));
    expect(texts.filter((text) => asked.includes(text))).toEqual(asked);
  });
});

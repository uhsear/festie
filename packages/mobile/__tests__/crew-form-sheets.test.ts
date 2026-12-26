import { createElement, type ReactElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Crew, CrewExpense, CrewMeetingPoint, CrewMember, CrewRideOffer, FestivalDay, User } from '@festie/shared/types';
import CrewExpenses from '../components/CrewExpenses';
import CrewMeetingPoints from '../components/CrewMeetingPoints';
import CrewPolls from '../components/CrewPolls';
import CrewRides from '../components/CrewRides';
import EndFade from '../components/EndFade';
import CrewFindTab from '../components/crew/CrewFindTab';
import CrewFormSheet from '../components/crew/CrewFormSheet';
import SheetTitle from '../components/SheetTitle';
import CrewPlanTab from '../components/crew/CrewPlanTab';

const h = vi.hoisted(() => {
  const state: Record<string, unknown> = {};
  // As a number, any token reads as 40.
  const token: object = new Proxy({}, { get: (_, key) => (key === Symbol.toPrimitive ? () => 40 : token) });
  return {
    state,
    token,
    effects: [] as (() => unknown)[],
    keyboard: { visible: false, field: null as unknown, on: {} as Record<string, () => void> },
    slots: [] as unknown[],
    at: 0,
    kept: new Map<string, unknown>(),
    position: (): Promise<unknown> => new Promise(() => {}),
    store: Object.assign((selector: (s: Record<string, unknown>) => unknown) => selector(state), { getState: () => state }),
  };
});

// No React renderer in this node harness: state lives in slots, and each call of a component is one render.
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  // Effects do not run by themselves. A test that needs them runs the ones of its last render.
  useEffect: (run: () => unknown) => void h.effects.push(run),
  useEffectEvent: (handler: unknown) => handler,
  useMemo: (make: () => unknown) => make(),
  useRef: (initial: unknown) => (h.slots[h.at++] ??= { current: initial }),
  useState: (initial: unknown) => {
    const at = h.at++;
    if (!(at in h.slots)) h.slots[at] = typeof initial === 'function' ? (initial as () => unknown)() : initial;
    return [
      h.slots[at],
      (next: unknown) => {
        h.slots[at] = typeof next === 'function' ? (next as (v: unknown) => unknown)(h.slots[at]) : next;
      },
    ];
  },
}));
vi.mock('react-native', () => ({
  AccessibilityInfo: { announceForAccessibility: () => {} },
  Alert: {},
  Keyboard: {
    addListener: (event: string, listener: () => void) => {
      h.keyboard.on[event] = listener;
      return { remove: () => {} };
    },
    isVisible: () => h.keyboard.visible,
  },
  Linking: {},
  Platform: { OS: 'ios' },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (styles: unknown) => styles },
  Text: 'Text',
  TextInput: { State: { currentlyFocusedInput: () => h.keyboard.field } },
  View: 'View',
  useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }),
}));
vi.mock('react-native-svg', () => ({ default: 'Svg', Defs: 'Defs', LinearGradient: 'LinearGradient', Rect: 'Rect', Stop: 'Stop' }));
vi.mock('react-native-reanimated', () => ({ default: { View: 'Animated.View' }, FadeIn: { duration: () => undefined } }));
vi.mock('@react-native-community/datetimepicker', () => ({ default: 'DateTimePicker', DateTimePickerAndroid: {} }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
vi.mock('expo-location', () => ({
  Accuracy: {},
  requestForegroundPermissionsAsync: async () => ({ status: 'granted' }),
  getCurrentPositionAsync: () => h.position(),
}));
vi.mock('expo-router', () => ({ useRouter: () => ({}) }));
vi.mock('@festie/shared/stores', () => ({
  useCrewStore: h.store,
  useFestivalStore: h.store,
  useFestivalDataStore: h.store,
  useFestivalModeStore: h.store,
  useLiveLocationStore: h.store,
  useUIStore: h.store,
}));
vi.mock('@festie/shared/hooks', () => ({
  useAutoArrive: () => {},
  useFestival: () => ({ getStageName: () => '' }),
  useCrewDaysIndex: () => null,
  useCurrentFestivalCrew: () => null,
  useFestivalArchivedById: () => false,
  useFestivalEnded: () => !!h.state.ended,
  useFestivalReadOnly: () => false,
}));
// The real one needs a renderer. It keeps one value per key as well.
vi.mock('@festie/shared/hooks/useKeptState', () => ({
  useKeptState: (key: string, initial: () => unknown) => {
    if (!h.kept.has(key)) h.kept.set(key, initial());
    return [
      h.kept.get(key),
      (next: unknown) => {
        h.kept.set(key, typeof next === 'function' ? (next as (v: unknown) => unknown)(h.kept.get(key)) : next);
      },
    ];
  },
}));
vi.mock('@festie/shared/services', () => ({ fetchPastMeetingPoints: async () => [], mapErrorToUserMessage: () => '' }));
vi.mock('../hooks/useNow', () => ({ useNow: () => Date.parse('2026-06-01T00:00:00Z') }));
vi.mock('../hooks/useTokens', () => ({
  MAX_FONT_SCALE: 1,
  makeStyles: () => () => h.token,
  typeScaleCap: (role: string) => `${role} cap`,
  typeStyle: () => ({}),
  useLargeText: () => false,
  useTokens: () => h.token,
}));
vi.mock('../hooks/useHaptics', () => ({ useHaptics: () => ({ select: () => {}, success: () => {} }) }));
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => false }));
vi.mock('../hooks/useKeptScroll', () => ({ useKeptScroll: () => ({ handlers: {}, release: () => {} }) }));
vi.mock('../hooks/useKeyboardScrollInset', () => ({ useKeyboardScrollInset: () => 0 }));
vi.mock('../hooks/useUndoableRemove', () => ({ useUndoableRemove: () => ({ hiddenIds: new Set() }) }));
vi.mock('../lib/accountFormat', () => ({ formatClockTime: (time: string) => time }));
vi.mock('../components/AppPressable', () => ({ default: 'AppPressable' }));
vi.mock('../components/AppSwitch', () => ({ default: 'AppSwitch' }));
vi.mock('../components/BeaconModal', () => ({ BeaconRow: 'BeaconRow' }));
vi.mock('../components/Button', () => ({ default: 'Button' }));
vi.mock('../components/CountBadge', () => ({ default: 'CountBadge' }));
vi.mock('../components/CrewActivity', () => ({ default: 'CrewActivity' }));
vi.mock('../components/CrewCheckIn', () => ({ default: 'CrewCheckIn' }));
vi.mock('../components/CrewHomeBase', () => ({ default: 'CrewHomeBase' }));
vi.mock('../components/CrewLiveLocation', () => ({ default: 'CrewLiveLocation' }));
vi.mock('../components/CrewPacking', () => ({ default: 'CrewPacking' }));
vi.mock('../components/CrewPhotoLink', () => ({ default: 'CrewPhotoLink' }));
vi.mock('../components/CrewPollCard', () => ({ default: 'CrewPollCard' }));
vi.mock('../components/CrewSectionPlaceholder', () => ({ default: 'CrewSectionPlaceholder' }));
vi.mock('../components/CrewSos', () => ({ default: 'CrewSos' }));
vi.mock('../components/CrewStatus', () => ({ default: 'CrewStatus' }));
vi.mock('../components/CrewSyncMarker', () => ({ default: 'CrewSyncMarker' }));
vi.mock('../components/LiveText', () => ({ default: 'LiveText' }));
vi.mock('../components/LowPowerControls', () => ({ LowPowerIndicator: 'LowPowerIndicator' }));
vi.mock('../components/PressableScale', () => ({ default: 'PressableScale' }));
vi.mock('../components/RowActions', () => ({ default: 'RowActions' }));
vi.mock('../components/SectionLabel', () => ({ default: 'SectionLabel' }));
vi.mock('../components/SheetShell', () => ({ default: 'SheetShell' }));
vi.mock('../components/TextField', () => ({ default: 'TextField' }));
vi.mock('../components/crew/CrewColumns', () => ({ default: 'CrewColumns' }));
vi.mock('../components/crew/CrewFacesRow', () => ({ default: 'CrewFacesRow' }));
vi.mock('../components/crew/CrewSection', () => ({ default: 'CrewSection' }));
vi.mock('../components/crew/CrewTopPicksCard', () => ({ default: 'CrewTopPicksCard' }));

// The Find tab test above only needs these two as names, so their own tests load the real ones.
const { default: CrewHomeBase } = await vi.importActual<typeof import('../components/CrewHomeBase')>('../components/CrewHomeBase');
const { default: CrewStatus } = await vi.importActual<typeof import('../components/CrewStatus')>('../components/CrewStatus');

type Props = Record<string, unknown>;
type Element = ReactElement<Props>;

/** Every element in a tree, also those handed over in a prop such as `left` or `footer`. */
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!node || typeof node !== 'object' || !('props' in node)) return [];
  const element = node as Element;
  return [element, ...Object.values(element.props).flatMap(elements)];
}
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Drives one form: `render` calls the component again with the state its handlers left behind. */
function driver(render: () => ReactNode) {
  const all = () => {
    h.at = 0;
    return elements(render());
  };
  const find = (key: string, value: string) => all().find(({ props }) => props[key] === value)?.props;
  const call = (props: Props | undefined, handler: string, ...args: unknown[]) =>
    (props?.[handler] as (...a: unknown[]) => unknown)(...args);
  const sheet = () => all().find(({ type }) => type === CrewFormSheet)!.props;
  return {
    find,
    sheet,
    press: (label: string) => call(find('accessibilityLabel', label) ?? find('label', label), 'onPress'),
    type: (label: string, text: string) => call(find('accessibilityLabel', label), 'onChangeText', text),
    edit: (name: string) => call(find('name', name), 'onSelect', 'edit'),
    close: () => call(sheet(), 'onClose'),
    value: (label: string) => find('accessibilityLabel', label)?.value,
  };
}

beforeEach(() => {
  h.slots.length = 0;
  h.at = 0;
  Object.assign(h.keyboard, { visible: false, field: null, on: {} });
  h.kept.clear();
  for (const key of Object.keys(h.state)) delete h.state[key];
  Object.assign(h.state, {
    crewMembers: [],
    sectionStatus: { polls: 'loaded', packing: 'loaded', rides: 'loaded', expenses: 'loaded' },
    expenses: [],
    unsentPayments: [],
    expenseBalances: [],
    settlements: [],
    leftBalances: [],
    remindedOn: {},
    expenseCurrency: 'USD',
    polls: [],
    packingItems: [],
    rideOffers: [],
    meetingPoints: [],
    sets: [],
    days: [],
    stages: [],
    error: null,
    loadError: null,
  });
});

describe('CrewFormSheet', () => {
  const tree = () => {
    h.at = 0;
    const footer = createElement('Button', { testID: 'main' } as object);
    const props = { visible: true, title: 'New poll', onClose: () => {}, footer };
    return elements(CrewFormSheet({ ...props, children: createElement('TextField', { testID: 'field' } as object) }));
  };
  const inBody = () => elements(tree().find(({ type }) => type === 'ScrollView')!.props.children);
  const ids = (list: Element[]) => list.map(({ props }) => props.testID).filter(Boolean);

  it('keeps the main button outside the scrolling fields, in a sheet that rides above the keyboard', () => {
    const sheet = tree().find(({ type }) => type === 'SheetShell')!.props;
    expect(ids(inBody())).toEqual(['field']);
    expect(ids(elements(sheet.children))).toEqual(['field']);
    expect(ids(elements(sheet.footer))).toEqual(['main']);
    expect(sheet.keyboardAvoiding).toBe(true);
    const body = tree().find(({ type }) => type === 'ScrollView')!.props;
    expect(body.keyboardShouldPersistTaps).toBe('handled');
    expect(body.keyboardDismissMode).toBe('on-drag');
    // SheetShell already lifts the sheet: a second inset would count the keyboard twice.
    expect(body).not.toHaveProperty('automaticallyAdjustKeyboardInsets');
  });

  it('lets its title grow to the cap of a title, so it stays larger than the labels below it', () => {
    const { title } = tree().find(({ type }) => type === 'SheetShell')!.props;
    expect(title).toBe('New poll');
    const header = SheetTitle({ children: title as string }).props;
    expect([header.accessibilityRole, header.maxFontSizeMultiplier]).toEqual(['header', 'display-sm cap']);
  });

  it('shows the error of a failed save above the fields, and leaves a failed load to the screen', () => {
    const errors = () => tree().filter(({ type }) => type === 'LiveText').map(({ props }) => props.children);
    expect(errors()).toEqual([]);
    h.state.error = 'Could not save';
    expect(errors()).toEqual(['Could not save']);
    expect(inBody().some(({ type }) => type === 'LiveText')).toBe(false);
    h.state.loadError = h.state.error;
    expect(errors()).toEqual([]);
  });

  const body = () => tree().find(({ type }) => type === 'ScrollView')!.props;
  const layout = (height: number) => ({ nativeEvent: { layout: { width: 390, height } } });

  it('scrolls the focused field into view when the keyboard opens, the body shrinks or the focus moves', () => {
    const scrollTo = vi.fn();
    const field = (y: number) => ({ measureLayout: (_: unknown, done: (x: number, y: number) => void) => done(0, y) });
    h.effects.length = 0;
    const props = body() as Record<'onLayout' | 'onFocus', (event?: unknown) => void> & { ref: { current: unknown } };
    props.ref.current = { getInnerViewRef: () => ({}), scrollTo };
    h.effects.forEach((run) => run());

    h.keyboard.field = field(300);
    props.onLayout(layout(500));
    props.onFocus();
    expect(scrollTo).not.toHaveBeenCalled();

    h.keyboard.visible = true;
    h.keyboard.on.keyboardDidShow!();
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 260, animated: true });
    props.onLayout(layout(200));
    expect(scrollTo).toHaveBeenCalledTimes(2);
    h.keyboard.field = field(400);
    props.onFocus();
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 360, animated: true });

    // A drag closes the keyboard: the growing body must not pull the form back.
    h.keyboard.on.keyboardWillHide!();
    props.onLayout(layout(500));
    expect(scrollTo).toHaveBeenCalledTimes(3);
  });

  it('fades the fields into the sheet while more of them lie below', () => {
    const fade = () => tree().find(({ type }) => type === EndFade)!.props;
    const props = body() as Record<string, (...args: unknown[]) => void>;
    props.onContentSizeChange!(390, 500);
    props.onLayout!(layout(500));
    expect([fade().side, fade().visible, fade().color === h.token]).toEqual(['bottom', false, true]);
    props.onLayout!(layout(200));
    expect(fade().visible).toBe(true);
    props.onScroll!({ nativeEvent: { contentOffset: { x: 0, y: 300 } } });
    expect(fade().visible).toBe(false);
  });
});

describe('the pinned footer of an empty form', () => {
  const props = { crewId: 'c1', currentUserId: 'u1', isOwner: true };
  it.each([
    ['poll', () => CrewPolls(props), 'Create poll'],
    ['ride', () => CrewRides(props), 'Post a ride'],
    ['meeting point', () => CrewMeetingPoints(props), 'Add meeting point'],
    ['expense', () => CrewExpenses({ crewId: 'c1', currentUserId: 'u1', members: [{ userId: 'u1', username: 'asir' }] }), 'Add expense'],
  ] as [string, () => ReactNode, string][])('caps the %s button and its hint, so large text leaves room for the fields', (_name, render, open) => {
    const form = driver(render);
    form.press(open);
    const footer = elements(form.sheet().footer);
    const parts = footer.filter(({ type }) => type === 'Button' || type === 'Text');
    expect(parts.map(({ type }) => type)).toEqual(['Button', 'Text']);
    for (const { props } of parts) expect(props.maxFontSizeMultiplier).toBe(1);
  });
});

describe('planned expense', () => {
  it('speaks the words it shows, the note about balances too', () => {
    const form = driver(() => CrewExpenses({ crewId: 'c1', currentUserId: 'u1', members: [] }));
    form.press('Add expense');
    const box = form.find('accessibilityRole', 'checkbox')!;
    const shown = elements(box.children).filter(({ type }) => type === 'Text').map(({ props }) => props.children);
    expect(shown).toEqual(['Planned expense', "Budget only. Doesn't change who owes what."]);
    expect(box.accessibilityLabel).toBe(shown.join('. '));
  });
});

describe('once the festival is over', () => {
  it('drops the add buttons, and keeps the poll without its reminder', () => {
    const poll = { id: 'p1', question: 'Which gate?', options: ['North', 'South'], votes: {}, created_by: 'u1' };
    h.state.polls = [poll];
    const props = { crewId: 'c1', currentUserId: 'u1', isOwner: true };
    const offers = () => {
      const polls = driver(() => CrewPolls(props));
      const card = polls.find('poll', poll as never);
      const seen = { poll: !!polls.find('label', 'Create poll'), remind: !!card?.onNudge, end: !!card?.onEnd };
      // The two sections share the state slots, so the second starts clean.
      h.slots.length = 0;
      const point = !!driver(() => CrewMeetingPoints(props)).find('label', 'Add meeting point');
      h.slots.length = 0;
      return { ...seen, point };
    };
    expect(offers()).toEqual({ poll: true, remind: true, end: true, point: true });
    h.state.ended = true;
    expect(offers()).toEqual({ poll: false, remind: false, end: true, point: false });
  });
});

describe('poll form', () => {
  const polls = () => driver(() => CrewPolls({ crewId: 'c1', currentUserId: 'u1', isOwner: true }));
  const fill = (form: ReturnType<typeof polls>) => {
    form.press('Create poll');
    form.press('Where to meet');
    form.type('Poll question', 'Which gate?');
    form.type('Poll option 1', 'North');
    form.type('Poll option 2', 'South');
  };
  const typed = (form: ReturnType<typeof polls>) => ({
    open: form.sheet().visible,
    where: form.find('accessibilityLabel', 'Where to meet')?.accessibilityState,
    question: form.value('Poll question'),
    options: [form.value('Poll option 1'), form.value('Poll option 2')],
  });
  const filled = { open: true, where: { checked: true }, question: 'Which gate?', options: ['North', 'South'] };

  it('keeps the typed poll and its kind when it closes, and the add button shows them again', () => {
    const form = polls();
    fill(form);
    form.close();
    expect(form.sheet().visible).toBe(false);
    form.press('Create poll');
    expect(typed(form)).toEqual(filled);
  });

  it('opens again with the typed poll after a failed save', async () => {
    h.state.createPoll = () => Promise.reject(new Error('boom'));
    const form = polls();
    fill(form);
    form.press('Create poll');
    expect(form.sheet().visible).toBe(false);
    await settled();
    expect(typed(form)).toEqual(filled);
  });

  it('starts empty after a save', async () => {
    h.state.createPoll = () => Promise.resolve({ id: 'p1' });
    const form = polls();
    fill(form);
    form.press('Create poll');
    await settled();
    form.press('Create poll');
    expect(typed(form)).toEqual({ open: true, where: { checked: false }, question: '', options: ['', ''] });
  });
});

describe('ride form', () => {
  const rides = () => driver(() => CrewRides({ crewId: 'c1', currentUserId: 'u1', isOwner: true }));
  const offer = { id: 'r1', driver: 'Sam', note: 'Two bags', created_by: 'u1', passenger_ids: [] } as unknown as CrewRideOffer;

  beforeEach(() => {
    h.state.rideOffers = [offer];
  });

  it('keeps a closed new ride apart from an edit in between', () => {
    const form = rides();
    form.press('Post a ride');
    form.type('Note', 'Leaving early');
    form.close();
    form.edit('Sam');
    expect(form.sheet()).toMatchObject({ visible: true, title: 'Edit ride' });
    expect([form.value('Driver'), form.value('Note')]).toEqual(['Sam', 'Two bags']);
    form.type('Note', 'Three bags');
    form.close();
    form.press('Post a ride');
    expect(form.sheet()).toMatchObject({ visible: true, title: 'New ride' });
    expect([form.value('Driver'), form.value('Note')]).toEqual(['', 'Leaving early']);
    form.close();
    form.edit('Sam');
    expect(form.value('Note')).toBe('Two bags');
  });

  it('cannot close during a save, and stays open with its values when the save fails', async () => {
    let fail!: (e: Error) => void;
    h.state.createRideOffer = () => new Promise((_, reject) => { fail = reject; });
    const form = rides();
    form.press('Post a ride');
    form.type('Note', 'Leaving early');
    form.press('Post ride');
    form.close();
    expect(form.sheet().visible).toBe(true);
    fail(new Error('boom'));
    await settled();
    expect(form.sheet().visible).toBe(true);
    expect(form.value('Note')).toBe('Leaving early');
  });

  it('starts empty after a save', async () => {
    h.state.createRideOffer = () => Promise.resolve({ id: 'r2' });
    const form = rides();
    form.press('Post a ride');
    form.type('Note', 'Leaving early');
    form.press('Post ride');
    await settled();
    expect(form.sheet().visible).toBe(false);
    form.press('Post a ride');
    expect(form.value('Note')).toBe('');
  });

  it('does not post a ride that holds only the prefilled driver, and still saves a new driver name', () => {
    h.state.crewMembers = [{ userId: 'u1', name: 'Ana' }];
    h.state.rideOffers = [{ ...offer, note: null }];
    const form = rides();
    form.press('Post a ride');
    expect(form.value('Driver')).toBe('Ana');
    expect(form.find('label', 'Post ride')?.disabled).toBe(true);
    form.type('Open seats', '3');
    expect(form.find('label', 'Post ride')?.disabled).toBe(false);
    form.close();
    form.edit('Sam');
    form.type('Driver', 'Samira');
    expect(form.find('label', 'Save ride')?.disabled).toBe(false);
  });

  it('asks for a time only after a day, and takes the 12:00 that the wheel opens on', () => {
    h.state.currentFestival = { id: 'f1', timeZone: 'America/New_York' };
    h.state.activeCrew = { id: 'c1', festivalId: 'f1', members: [] };
    h.state.days = [{ id: 'd1', date: '2026-07-03', label: 'Friday' }];
    const form = rides();
    form.press('Post a ride');
    expect(form.find('accessibilityLabel', 'Time, pick a time')).toBeUndefined();
    form.press('Day Friday');
    form.press('Time, pick a time');
    expect(form.find('accessibilityLabel', '12:00, change time')).toBeDefined();
    expect(form.find('label', 'Post ride')?.disabled).toBe(false);
  });
});

/** The labels of the buttons in the pinned footer and among the scrolling fields. */
const buttons = (sheet: Props) => {
  const labels = (node: unknown) => elements(node).flatMap(({ type, props }) => (type === 'Button' ? [props.label] : []));
  return { footer: labels(sheet.footer), fields: labels(sheet.children) };
};

describe('money of a person who left', () => {
  it('says why it still counts, also when nobody owes anything', () => {
    h.state.expenses = [{ id: 'e1', description: 'Ice', amount: 3, category: 'other', paid_by: 'u1', split_with: ['u1'] }];
    h.state.leftBalances = [{ userId: 'ben', username: 'Ben', balance: -1 }];
    h.state.expenseCurrency = 'EUR';
    const all = elements(CrewExpenses({ crewId: 'c1', currentUserId: 'u1', members: [] }));
    expect(all.map(({ props }) => props.children)).toContain(
      'Ben left and still owed €1.00. The people who shared those costs now share it.',
    );
  });
});

describe('expense form', () => {
  const people = (...ids: string[]) => ids.map((userId) => ({ userId, name: userId }) as CrewMember);
  const money = (members = people('u1', 'u2')) =>
    driver(() => CrewExpenses({ crewId: 'c1', members, currentUserId: 'u1' }));
  const taxi = {
    id: 'e1',
    description: 'Taxi',
    amount: 30,
    category: 'other',
    paid_by: 'u1',
    created_by: 'u1',
    split_with: ['u1', 'u2'],
    created_at: '2026-06-01T00:00:00Z',
  } as unknown as CrewExpense;
  const add = (form: ReturnType<typeof money>, description: string, amount: string) => {
    form.press('Add expense');
    form.type('Expense description', description);
    form.type('Expense amount', amount);
  };
  const typed = (form: ReturnType<typeof money>) => [
    form.sheet().visible,
    form.sheet().title,
    form.value('Expense description'),
    form.value('Expense amount'),
  ];

  beforeEach(() => {
    h.state.expenses = [taxi];
    h.state.showToast = () => {};
  });

  it('pins the main button below the fields, for a new expense and an edit', () => {
    const form = money();
    form.press('Add expense');
    expect(buttons(form.sheet())).toEqual({ footer: ['Add'], fields: [] });
    form.close();
    form.edit('Taxi');
    expect(buttons(form.sheet())).toEqual({ footer: ['Save changes'], fields: [] });
  });

  it('keeps a closed new expense apart from an edit in between, also after the tab unmounts', () => {
    const form = money();
    add(form, 'Dinner', '12');
    form.press('Category Food');
    form.close();
    expect(form.sheet().visible).toBe(false);
    form.edit('Taxi');
    expect(typed(form)).toEqual([true, 'Edit expense', 'Taxi', '30']);
    form.close();
    h.slots.length = 0;
    form.press('Add expense');
    expect(typed(form)).toEqual([true, 'New expense', 'Dinner', '12']);
    expect(form.find('accessibilityLabel', 'Category Food')?.accessibilityState).toEqual({ selected: true });
  });

  it('starts empty after a save', async () => {
    h.state.addExpense = () => Promise.resolve('saved');
    const form = money();
    add(form, 'Dinner', '12');
    form.press('Add expense');
    await settled();
    form.press('Add expense');
    expect(typed(form)).toEqual([true, 'New expense', '', '']);
  });

  it('reopens with a failed expense, and still has the draft that was closed meanwhile', async () => {
    let fail!: (e: Error) => void;
    h.state.addExpense = () => new Promise((_, reject) => { fail = reject; });
    const form = money();
    add(form, 'Dinner', '12');
    form.press('Add expense');
    add(form, 'Tickets', '80');
    form.close();
    fail(new Error('boom'));
    await settled();
    expect(typed(form)).toEqual([true, 'New expense', 'Dinner', '12']);
    form.close();
    form.press('Add expense');
    expect(typed(form)).toEqual([true, 'New expense', 'Dinner', '12']);
    h.state.addExpense = () => Promise.resolve('saved');
    form.press('Add expense');
    form.press('Add expense');
    expect(typed(form)).toEqual([true, 'New expense', 'Tickets', '80']);
  });

  it('cannot close during a save, and stays open with its values when the save fails', async () => {
    let fail!: (e: Error) => void;
    h.state.updateExpense = () => new Promise((_, reject) => { fail = reject; });
    const form = money();
    form.edit('Taxi');
    form.type('Expense amount', '35');
    form.press('Save changes to expense');
    form.close();
    expect(form.sheet().visible).toBe(true);
    fail(new Error('boom'));
    await settled();
    expect(typed(form)).toEqual([true, 'Edit expense', 'Taxi', '35']);
  });

  it('keeps a typed and a failed expense while the crew currency is unknown', async () => {
    const plan = (known: boolean) => {
      h.state.sectionStatus = { expenses: known ? 'loaded' : 'error' };
    };
    const shown = (form: ReturnType<typeof money>) => [!!form.find('noun', 'the crew currency'), !!form.find('accessibilityLabel', 'Expense amount')];
    let fail!: (e: Error) => void;
    h.state.addExpense = () => new Promise((_, reject) => { fail = reject; });
    plan(true);
    const form = money();
    add(form, 'Dinner', '12');
    plan(false);
    expect(shown(form)).toEqual([true, false]);
    plan(true);
    expect(typed(form)).toEqual([true, 'New expense', 'Dinner', '12']);
    form.press('Add expense');
    plan(false);
    fail(new Error('boom'));
    await settled();
    expect(shown(form)).toEqual([true, false]);
    plan(true);
    expect(typed(form)).toEqual([true, 'New expense', 'Dinner', '12']);
  });

  it('keeps the error in its place with a busy button while the plan loads again', () => {
    const form = money();
    const block = (status: string) => {
      h.state.sectionStatus = { expenses: status };
      // A real render runs again after a state change during it.
      form.find('noun', '');
      const part = form.find('noun', 'the crew currency');
      return part && [part.status, part.busy];
    };
    expect(block('loading')).toBeUndefined();
    expect(['error', 'loading', 'error', 'loading'].map(block)).toEqual([['error', false], ['error', true], ['error', false], ['error', true]]);
    expect(block('loaded')).toBeUndefined();
    // The next load after a good one is a first load again.
    expect(block('loading')).toBeUndefined();
  });

  it('never blocks the next crew with the failure of the one before', () => {
    let crewId = 'c1';
    h.state.expenses = [];
    const form = driver(() => CrewExpenses({ crewId, members: people('u1', 'u2'), currentUserId: 'u1' }));
    const shown = () => {
      // A real render runs again after a state change during it.
      form.find('noun', '');
      const part = form.find('noun', 'expenses');
      return part && [part.status, part.busy];
    };
    h.state.sectionStatus = { expenses: 'error' };
    expect(shown()).toEqual(['error', false]);
    h.state.sectionStatus = { expenses: 'loading' };
    expect(shown()).toEqual(['error', true]);
    crewId = 'c2';
    expect(shown()).toEqual(['loading', false]);
  });

  it('splits a draft among the crew again when someone in it left', () => {
    const before = money(people('u1', 'u2', 'u3'));
    add(before, 'Dinner', '12');
    before.close();
    const addExpense = vi.fn(() => Promise.resolve('saved'));
    h.state.addExpense = addExpense;
    const after = money();
    after.press('Add expense');
    after.press('Add expense');
    expect(addExpense).toHaveBeenCalledWith('c1', expect.objectContaining({ description: 'Dinner', splitWith: ['u1', 'u2'] }));
  });
});

describe('meeting point form', () => {
  const props = { crewId: 'c1', currentUserId: 'u1', isOwner: true };
  const points = () => driver(() => CrewMeetingPoints(props));
  const gate = { id: 'm1', label: 'Gate', location: 'North side', type: 'general', created_by: 'u1' } as CrewMeetingPoint;
  const add = (form: ReturnType<typeof points>) => {
    form.press('Add meeting point');
    form.type('Meeting point name', 'Ferris wheel');
    form.type('Meeting point place', 'East side');
  };
  const typed = (form: ReturnType<typeof points>) => [
    form.sheet().visible,
    form.sheet().title,
    form.value('Meeting point name'),
    form.value('Meeting point place'),
  ];
  const filled = [true, 'New meeting point', 'Ferris wheel', 'East side'];

  beforeEach(() => {
    h.state.meetingPoints = [gate];
    h.state.sectionStatus = { meetingPoints: 'loaded' };
  });

  it('pins the main button below the fields, for a new point and an edit', () => {
    const form = points();
    form.press('Add meeting point');
    expect(buttons(form.sheet())).toEqual({ footer: ['Add'], fields: ['Use my location'] });
    form.close();
    form.edit('Gate');
    expect(buttons(form.sheet())).toEqual({ footer: ['Save'], fields: ['Use my location'] });
  });

  it('keeps a closed new point apart from an edit in between', () => {
    const form = points();
    add(form);
    form.close();
    expect(form.sheet().visible).toBe(false);
    form.edit('Gate');
    expect(typed(form)).toEqual([true, 'Edit meeting point', 'Gate', 'North side']);
    form.close();
    form.press('Add meeting point');
    expect(typed(form)).toEqual(filled);
  });

  it('opens again with the typed point after a failed save, and empty after a saved one', async () => {
    h.state.createMeetingPoint = () => Promise.reject(new Error('boom'));
    const form = points();
    add(form);
    form.press('Add meeting point');
    expect(form.sheet().visible).toBe(false);
    await settled();
    expect(typed(form)).toEqual(filled);
    h.state.createMeetingPoint = () => Promise.resolve(gate);
    form.press('Add meeting point');
    await settled();
    form.press('Add meeting point');
    expect(typed(form)).toEqual([true, 'New meeting point', '', '']);
  });

  const timed = (days: FestivalDay[]) => driver(() => CrewMeetingPoints({ ...props, days }));
  const says = (form: ReturnType<typeof points>, text: string) =>
    elements(form.sheet().footer).some(({ props: { children } }) => children === text);

  it('says that a chosen day needs a time, and takes the 12:00 that the wheel opens on', () => {
    const form = timed([{ id: 'd1', date: '2026-07-03', label: 'Friday' } as FestivalDay]);
    add(form);
    form.press('Meet on Friday');
    expect(form.find('label', 'Add')?.disabled).toBe(true);
    expect(says(form, 'Pick a time, or choose No time.')).toBe(true);
    form.press('Meeting time, not set, change');
    const noon = new Date(2026, 6, 3, 12).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    expect(form.find('accessibilityLabel', `Meeting time, ${noon}, change`)).toBeDefined();
    expect(form.find('label', 'Add')?.disabled).toBe(false);
    expect(says(form, 'Pick a time, or choose No time.')).toBe(false);
  });

  it('takes the date that the calendar opens on when the festival has no days', () => {
    const form = timed([]);
    add(form);
    form.press('Meeting date, not set, change');
    const today = new Date().toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
    expect(form.find('accessibilityLabel', `Meeting date, ${today}, change`)).toBeDefined();
  });

  it('cannot close during a save', () => {
    h.state.updateMeetingPoint = () => new Promise(() => {});
    const form = points();
    form.edit('Gate');
    form.type('Meeting point name', 'West gate');
    form.press('Save meeting point');
    form.close();
    expect(typed(form)).toEqual([true, 'Edit meeting point', 'West gate', 'North side']);
  });

  it('drops a closed new point when another crew takes the place of the open one', () => {
    let crewId = 'c1';
    let mounted: string | null = null;
    const form = driver(() => {
      const tab = { crew: { id: crewId, members: [] }, user: { id: 'u1' } };
      const section = elements(CrewFindTab(tab as unknown as Parameters<typeof CrewFindTab>[0])).find(
        ({ type }) => type === CrewMeetingPoints,
      )!;
      // As React does: another key mounts a new section, which starts with its own state.
      if (section.key !== mounted) h.slots.length = 0;
      mounted = section.key;
      return CrewMeetingPoints(section.props as unknown as Parameters<typeof CrewMeetingPoints>[0]);
    });
    add(form);
    form.close();
    form.press('Add meeting point');
    expect(typed(form)).toEqual(filled);
    form.close();
    crewId = 'c2';
    form.press('Add meeting point');
    expect(typed(form)).toEqual([true, 'New meeting point', '', '']);
  });

  describe('section on Find', () => {
    /** What Find draws from the title down, in order, with the meeting points section opened up. */
    const drawn = (homeBaseLocation: string | null, noPoints = false) => {
      const tab = { crew: { id: 'c1', members: [], homeBaseLocation }, user: { id: 'u1' } };
      const render = () => {
        h.at = 0;
        return CrewFindTab(tab as unknown as Parameters<typeof CrewFindTab>[0]);
      };
      const section = () => elements(render()).find(({ type }) => type === CrewMeetingPoints)!;
      if (noPoints) (section().props.onEmptyChange as (empty: boolean) => void)(true);
      const walk = (node: unknown): string[] => {
        if (Array.isArray(node)) return node.flatMap(walk);
        if (!node || typeof node !== 'object' || !('props' in node)) return [];
        const { type, props: own } = node as Element;
        if (type === CrewMeetingPoints) {
          h.at = 100;
          return noPoints ? [] : walk(CrewMeetingPoints(own as unknown as Parameters<typeof CrewMeetingPoints>[0]));
        }
        if (type === 'SectionLabel') return [String(own.children)];
        if (type === 'Button') return [`${own.label} (${own.variant}, ${own.size})`];
        if (type === 'CrewHomeBase') return ['Home Base'];
        if (type === 'RowActions') return [String(own.name)];
        return type === CrewFormSheet ? [] : walk(own.children);
      };
      const { left } = elements(render()).find(({ type }) => type === 'CrewColumns')!.props;
      const all = walk(left);
      return all.slice(all.indexOf('Live location') + 1);
    };
    const button = 'Add meeting point (primary, sm)';

    it('puts the small add button in the title row, and a saved Home Base before the points', () => {
      expect(drawn('Camp 4')).toEqual(['Meeting points', button, 'Home Base', 'Gate']);
    });

    it('offers to set a Home Base below the points', () => {
      expect(drawn(null)).toEqual(['Meeting points', button, 'Gate', 'Home Base']);
    });

    it('keeps the title and a saved Home Base when an ended festival has no points, and no title without one', () => {
      expect(drawn('Camp 4', true)).toEqual(['Meeting points', 'Home Base']);
      // CrewHomeBase draws nothing here: nobody can set one on an ended festival.
      expect(drawn(null, true)).toEqual(['Home Base']);
    });
  });

  it('stays inline on its own page, which is a sheet already', () => {
    h.at = 0;
    const page = elements(CrewMeetingPoints({ ...props, formOnly: true }));
    expect(page.some(({ type }) => type === CrewFormSheet)).toBe(false);
    expect(buttons({ children: page }).fields).toContain('Add');
  });
});

describe('status sheet', () => {
  const status = () => driver(() => CrewStatus({ crewId: 'c1', currentUserId: 'u1' }));
  const open = () => {
    const form = status();
    form.press('Share status');
    return form;
  };
  const shown = (form: ReturnType<typeof status>) => [form.sheet().visible, form.sheet().title];

  beforeEach(() => {
    h.state.crewStatuses = [];
    h.position = () => new Promise(() => {});
  });

  it('says that a tap sends, and moves On my way to a second step with its button pinned', () => {
    const form = open();
    expect(shown(form)).toEqual([true, 'Share my status']);
    expect(form.find('children', 'Tap one to send it to your crew.')).toBeDefined();
    expect(buttons(form.sheet())).toEqual({ footer: [], fields: [] });
    form.press('On my way…');
    expect(shown(form)).toEqual([true, 'On my way']);
    expect(buttons(form.sheet())).toEqual({ footer: ['Share status'], fields: ['Use my location'] });
    form.close();
    expect(form.sheet().visible).toBe(false);
  });

  it('cannot close during a send, and keeps the typed note when the send fails', async () => {
    let fail!: (e: Error) => void;
    h.state.updateMyStatus = () => new Promise((_, reject) => { fail = reject; });
    const form = open();
    form.press('On my way…');
    form.type('Status note', 'Getting water');
    form.press('Share status');
    form.close();
    expect(form.sheet().visible).toBe(true);
    fail(new Error('boom'));
    await settled();
    expect(shown(form)).toEqual([true, 'On my way']);
    expect(form.value('Status note')).toBe('Getting water');
  });

  it('closes after a tapped status is sent', async () => {
    const send = vi.fn(async () => {});
    h.state.updateMyStatus = send;
    const form = open();
    form.press('At camp');
    await settled();
    expect(send).toHaveBeenCalledWith('c1', expect.objectContaining({ status: 'at-camp' }), 'u1');
    expect(form.sheet().visible).toBe(false);
  });

  it('can close while Lost waits for a position, takes no second tap, and still sends it', async () => {
    let locate!: (fix: unknown) => void;
    h.position = () => new Promise((resolve) => { locate = resolve; });
    const send = vi.fn(async () => {});
    h.state.updateMyStatus = send;
    const form = open();
    form.press('Lost — come find me');
    await settled();
    form.close();
    expect(form.sheet().visible).toBe(false);
    form.press('Share status');
    form.press('At camp');
    expect(send).not.toHaveBeenCalled();
    locate({ coords: { latitude: 1, longitude: 2 } });
    await settled();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith('c1', expect.objectContaining({ status: 'lost', position: { lat: 1, lng: 2 } }), 'u1');
  });
});

describe('Home Base form', () => {
  const card = (location: string | null = 'North gate') =>
    driver(() => CrewHomeBase({ crewId: 'c1', location, time: null, isOwner: true }));

  it('pins Save below the fields and names the sheet for what it does', () => {
    const none = card(null);
    none.press('Set Home Base');
    expect(none.sheet()).toMatchObject({ visible: true, title: 'Set Home Base' });
    expect(buttons(none.sheet())).toEqual({ footer: ['Save'], fields: [] });
    h.slots.length = 0;
    const set = card();
    set.press('Home Base North gate');
    expect(set.sheet()).toMatchObject({ visible: true, title: 'Edit Home Base' });
    expect(buttons(set.sheet())).toEqual({ footer: ['Save'], fields: ['Remove Home Base'] });
  });

  it('moves on with Return and saves only from Plan B', () => {
    const save = vi.fn(() => Promise.resolve('sent'));
    h.state.updateHomeBase = save;
    const form = card();
    const field = (label: string) => form.find('accessibilityLabel', label)!;
    const submit = (label: string) => (field(label).onSubmitEditing as () => void)();
    for (const [from, to] of [['Home Base location', 'Home Base time'], ['Home Base time', 'Plan B (optional)']] as const) {
      const focus = vi.fn();
      (field(to).inputRef as { current: unknown }).current = { focus };
      expect(field(from).returnKeyType).toBe('next');
      submit(from);
      expect(focus).toHaveBeenCalledOnce();
    }
    expect(save).not.toHaveBeenCalled();
    submit('Plan B (optional)');
    expect(save).toHaveBeenCalledOnce();
  });

  it('shows a bad time at the time field', () => {
    const form = card();
    form.press('Home Base North gate');
    form.type('Home Base time', 'soonish');
    form.press('Save Home Base');
    expect(form.find('accessibilityLabel', 'Home Base time')!.error).toBe('Use a time like 6:00 PM');
  });

  it('cannot close during a save, and keeps the typed place over a close', async () => {
    let fail!: (e: Error) => void;
    h.state.updateHomeBase = () => new Promise((_, reject) => { fail = reject; });
    const form = card();
    form.press('Home Base North gate');
    form.type('Home Base location', 'South gate');
    form.press('Save Home Base');
    form.close();
    expect(form.sheet().visible).toBe(true);
    fail(new Error('boom'));
    await settled();
    form.close();
    expect(form.sheet().visible).toBe(false);
    form.press('Home Base North gate');
    expect(form.value('Home Base location')).toBe('South gate');
  });
});

describe('Plan tab rows for a crew', () => {
  const pane = (loaded: number, onCrew = 0, readOnly = false) => {
    const people = (n: number) => Array.from({ length: n }, (_, i) => ({ userId: `u${i}` }));
    h.state.crewMembers = people(loaded);
    const props = {
      crew: { id: 'c1', members: people(onCrew) } as unknown as Crew,
      user: { id: 'u0' } as User,
      readOnly,
    };
    h.at = 0;
    return elements(CrewPlanTab(props as unknown as Parameters<typeof CrewPlanTab>[0]));
  };
  const rows = (...crew: Parameters<typeof pane>) =>
    pane(...crew).flatMap(({ props: { testID } }) =>
      typeof testID === 'string' ? [testID.replace('crew-action-', '')] : [],
    );

  it('keeps Crew plan and Compare schedules until the member list has loaded', () => {
    expect(rows(0)).toEqual(['plan', 'compare-grid', 'share-plan-planning']);
  });

  it('hides both for a crew of one, whichever list has the member', () => {
    expect(rows(1)).toEqual(['share-plan-planning']);
    expect(rows(0, 1)).toEqual(['share-plan-planning']);
    expect(rows(1, 0, true)).toEqual([]);
  });

  it('shows both from two members up', () => {
    expect(rows(2)).toEqual(['plan', 'compare-grid', 'share-plan-planning']);
    expect(rows(2, 0, true)).toEqual(['plan', 'compare-grid']);
  });

  it('says so when an archived crew of one planned nothing, and only once every list has loaded', () => {
    const line = (...crew: Parameters<typeof pane>) =>
      pane(...crew).some(({ props }) => props.children === 'Nothing was planned here.');
    expect(line(1, 0, true)).toBe(true);
    expect(line(1)).toBe(false);
    expect(line(2, 0, true)).toBe(false);
    for (const [list, key] of [['polls', 'polls'], ['packingItems', 'packing'], ['rideOffers', 'rides']] as const) {
      h.state[list] = [{ id: 'x' }];
      expect(line(1, 0, true), list).toBe(false);
      h.state[list] = [];
      h.state.sectionStatus = { polls: 'loaded', packing: 'loaded', rides: 'loaded', [key]: 'error' };
      expect(line(1, 0, true), key).toBe(false);
      h.state.sectionStatus = { polls: 'loaded', packing: 'loaded', rides: 'loaded' };
    }
  });
});

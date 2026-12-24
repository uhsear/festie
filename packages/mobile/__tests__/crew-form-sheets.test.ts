import { createElement, type ReactElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Crew, CrewExpense, CrewMeetingPoint, CrewMember, CrewRideOffer, User } from '@festie/shared/types';
import CrewExpenses from '../components/CrewExpenses';
import CrewMeetingPoints from '../components/CrewMeetingPoints';
import CrewPolls from '../components/CrewPolls';
import CrewRides from '../components/CrewRides';
import CrewFindTab from '../components/crew/CrewFindTab';
import CrewFormSheet from '../components/crew/CrewFormSheet';
import CrewPlanTab from '../components/crew/CrewPlanTab';

const h = vi.hoisted(() => {
  const state: Record<string, unknown> = {};
  const token: object = new Proxy({}, { get: () => token });
  return {
    state,
    token,
    slots: [] as unknown[],
    at: 0,
    kept: new Map<string, unknown>(),
    store: Object.assign((selector: (s: Record<string, unknown>) => unknown) => selector(state), { getState: () => state }),
  };
});

// No React renderer in this node harness: state lives in slots, and each call of a component is one render.
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useEffect: () => {},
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
  Keyboard: {},
  Linking: {},
  Platform: { OS: 'ios' },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  Text: 'Text',
  TextInput: {},
  View: 'View',
  useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }),
}));
vi.mock('react-native-reanimated', () => ({ default: { View: 'Animated.View' }, FadeIn: { duration: () => undefined } }));
vi.mock('@react-native-community/datetimepicker', () => ({ default: 'DateTimePicker', DateTimePickerAndroid: {} }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
vi.mock('expo-location', () => ({}));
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
  useCrewDaysIndex: () => null,
  useCurrentFestivalCrew: () => null,
  useFestivalArchivedById: () => false,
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
vi.mock('../components/RowActions', () => ({ default: 'RowActions' }));
vi.mock('../components/SectionLabel', () => ({ default: 'SectionLabel' }));
vi.mock('../components/SheetShell', () => ({ default: 'SheetShell' }));
vi.mock('../components/TextField', () => ({ default: 'TextField' }));
vi.mock('../components/crew/CrewColumns', () => ({ default: 'CrewColumns' }));
vi.mock('../components/crew/CrewFacesRow', () => ({ default: 'CrewFacesRow' }));
vi.mock('../components/crew/CrewSection', () => ({ default: 'CrewSection' }));
vi.mock('../components/crew/CrewTopPicksCard', () => ({ default: 'CrewTopPicksCard' }));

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
  h.kept.clear();
  for (const key of Object.keys(h.state)) delete h.state[key];
  Object.assign(h.state, {
    crewMembers: [],
    sectionStatus: { polls: 'loaded', packing: 'loaded', rides: 'loaded' },
    expenses: [],
    unsentPayments: [],
    expenseBalances: [],
    settlements: [],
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
    expect(ids(inBody())).toEqual(['field']);
    expect(ids(tree())).toEqual(['field', 'main']);
    expect(tree().find(({ type }) => type === 'SheetShell')!.props.keyboardAvoiding).toBe(true);
    const body = tree().find(({ type }) => type === 'ScrollView')!.props;
    expect(body.keyboardShouldPersistTaps).toBe('handled');
    // SheetShell already lifts the sheet: a second inset would count the keyboard twice.
    expect(body).not.toHaveProperty('automaticallyAdjustKeyboardInsets');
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
});

/** The labels of the buttons in the pinned footer and among the scrolling fields. */
const buttons = (sheet: Props) => {
  const labels = (node: unknown) => elements(node).flatMap(({ type, props }) => (type === 'Button' ? [props.label] : []));
  return { footer: labels(sheet.footer), fields: labels(sheet.children) };
};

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

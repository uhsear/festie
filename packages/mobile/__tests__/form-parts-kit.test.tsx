// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { colors, radii, spacing } from '@festie/shared/tokens';
import Checkbox from '../components/Checkbox';
import DobTermsFields from '../components/DobTermsFields';
import Meter from '../components/Meter';
import Radio from '../components/Radio';
import TextField from '../components/TextField';

type HostProps = Record<string, unknown> & { children?: ReactNode; style?: unknown };

interface Part {
  kind: string;
  props: Record<string, unknown> & { style: Record<string, unknown> };
}

// Each host part notes its props as it renders, with the style flattened as React Native does it.
const { host, flatten, seen } = vi.hoisted(() => {
  const seen: Part[] = [];
  const flatten = (style: unknown): Record<string, unknown> =>
    Array.isArray(style) ? Object.assign({}, ...style.map(flatten)) : ((style || {}) as Record<string, unknown>);
  const host = (kind: string) =>
    function Host({ children, ...props }: HostProps) {
      seen.push({ kind, props: { ...props, style: flatten(props.style) } });
      return children ?? null;
    };
  return { host, flatten, seen };
});

const screen = vi.hoisted(() => ({ fontScale: 1 }));
vi.mock('react-native', () => ({
  Modal: host('Modal'),
  Platform: { OS: 'android' },
  Pressable: host('RawPressable'),
  Text: host('Text'),
  TextInput: host('TextInput'),
  View: host('View'),
  StyleSheet: { flatten },
  useWindowDimensions: () => screen,
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock('@react-native-community/datetimepicker', () => ({ default: host('DateTimePicker'), DateTimePickerAndroid: {} }));
vi.mock('@festie/shared/stores', () => ({ useUIStore: () => 'stage' }));
vi.mock('../components/Button', () => ({ default: host('Button') }));
vi.mock('../components/DisplayWords', () => ({ default: host('DisplayWords') }));
vi.mock('../components/GuestLegalFooter', () => ({ openPage: () => {} }));
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => false }));
vi.mock('react-native-svg', () => ({ default: host('Svg'), Path: host('Path') }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: host('Ionicons') }));
vi.mock('../components/AppPressable', () => ({ default: host('Pressable') }));
vi.mock('../hooks/useTokens', () => {
  const t = { colors, radii, spacing, iconSize: { sm: 16, md: 20 }, minTarget: 44 };
  return { makeStyles: (make: (tokens: typeof t) => unknown) => () => make(t), typeStyle: () => ({ lineHeight: 24 }), useTokens: () => t };
});

function parts(element: ReactNode): Part[] {
  seen.length = 0;
  renderToStaticMarkup(element);
  return [...seen];
}
const only = (list: Part[], kind: string) => {
  const found = list.filter((p) => p.kind === kind);
  expect(found).toHaveLength(1);
  return found[0]!.props;
};

describe('Checkbox and Radio', () => {
  it.each([
    ['checkbox', Checkbox, { checked: true, disabled: false }],
    ['radio', Radio, { checked: true, selected: true, disabled: false }],
  ] as const)('a %s tells its role and state on a row of at least 44', (role, Choice, state) => {
    const row = only(parts(<Choice checked label="Daylight" onPress={() => {}} />), 'Pressable');
    expect(row.accessibilityRole).toBe(role);
    expect(row.accessibilityState).toEqual(state);
    expect(row.style.minHeight).toBeGreaterThanOrEqual(44);
  });

  it('draws the check only when it is on', () => {
    expect(parts(<Checkbox checked label="Water" />).filter((p) => p.kind === 'Path')).toHaveLength(1);
    expect(parts(<Checkbox checked={false} label="Water" />).filter((p) => p.kind === 'Path')).toHaveLength(0);
  });

  it('is off in state and ink when disabled', () => {
    const list = parts(<Checkbox checked={false} disabled label="Water" />);
    expect(only(list, 'Pressable').accessibilityState).toEqual({ checked: false, disabled: true });
    expect(only(list, 'Text').style.color).toBe(colors.text.disabled);
  });
});

describe('the terms row of sign-up', () => {
  it.each([1, 1.3, 2, 3.1])('keeps the box on the middle of the first line at text size %s', (fontScale) => {
    screen.fontScale = fontScale;
    const list = parts(
      <DobTermsFields dob={null} onDobChange={() => {}} tosAccepted={false} onToggleTos={() => {}} scrollRef={{ current: null }} />,
    );
    screen.fontScale = 1;
    const box = list.find((p) => p.props.accessibilityRole === 'checkbox')!.props.style;
    const words = list.find((p) => p.kind === 'Text' && p.props.onPress)!.props.style;
    // The row lays both out from its top. The box is 24 high inside its padding, and the line is 21 at 100 % text.
    const boxMiddle = Number(box.marginTop ?? 0) + Number(box.paddingVertical) + 12;
    expect(Number(words.paddingTop) + (21 * fontScale) / 2).toBeCloseTo(boxMiddle);
  });
});

describe('TextField', () => {
  it('is 48 high and speaks its label and its mistake', () => {
    const list = parts(<TextField label="Email" error="Enter your email." help="We send one mail." value="" />);
    const input = only(list, 'TextInput');
    expect(input.style.minHeight).toBe(48);
    expect(input.accessibilityLabel).toBe('Email');
    expect(input.accessibilityHint).toBe('Enter your email.');
    expect(input.style.borderColor).toBe(colors.text.danger);
    const alert = list.filter((p) => p.props.accessibilityRole === 'alert');
    expect(alert).toHaveLength(1);
    expect(alert[0]!.props.accessibilityLiveRegion).toBe('assertive');
  });

  it('sets no line height on one line, because iOS then draws the words low at large text', () => {
    const lineHeight = (field: ReactNode) => only(parts(field), 'TextInput').style.lineHeight;
    expect(lineHeight(<TextField label="What was it?" />)).toBeUndefined();
    expect(lineHeight(<TextField search accessibilityLabel="Search artists" />)).toBeUndefined();
    expect(lineHeight(<TextField label="Notes" multiline />)).toBe(24);
  });

  it('gives its help to the input as the hint', () => {
    expect(only(parts(<TextField label="Email" help="We send one mail." />), 'TextInput').accessibilityHint).toBe('We send one mail.');
  });

  it('shows the X of a search field only while there is text', () => {
    const names = (value: string) =>
      parts(<TextField search accessibilityLabel="Search artists" value={value} />)
        .filter((p) => p.kind === 'Pressable')
        .map((p) => p.props.accessibilityLabel);
    expect(names('')).toEqual([]);
    expect(names('rez')).toEqual(['Clear search']);
  });
});

describe('Meter', () => {
  it.each([
    [42, '42%'],
    [-5, '0%'],
    [140, '100%'],
  ])('draws %s as a fill of %s', (value, width) => {
    const views = parts(<Meter value={value} />).filter((p) => p.kind === 'View');
    expect(views.at(-1)!.props.style.width).toBe(width);
  });
});

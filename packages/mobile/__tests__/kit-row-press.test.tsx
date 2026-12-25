// A Row with the real AppPressable and the real tokens: its grounds and its spaces.
// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement, ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { colors } from '@festie/shared/tokens';
import Row from '../components/Row';

type Style = Record<string, unknown>;
type StyleInput = Style | StyleInput[] | false | null | undefined;
type Children = ReactNode | ((state: { pressed: boolean }) => ReactNode);

const h = vi.hoisted(() => ({ pressed: false, styles: [] as Record<string, unknown>[] }));
vi.mock('react-native', () => {
  const flatten = (style: StyleInput): Style => (Array.isArray(style) ? Object.assign({}, ...style.map(flatten)) : style || {});
  return {
    Platform: { OS: 'ios', select: (of: { ios?: unknown }) => of.ios },
    StyleSheet: { flatten, absoluteFill: { position: 'absolute' }, create: (styles: unknown) => styles },
    Text: ({ children }: { children?: ReactNode }) => children ?? null,
    View: ({ children, style }: { children?: ReactNode; style?: StyleInput }) => {
      h.styles.push(flatten(style));
      return children ?? null;
    },
    Pressable: ({ children }: { children?: Children }) => (typeof children === 'function' ? children({ pressed: h.pressed }) : children),
    useWindowDimensions: () => ({ width: 390, fontScale: 1 }),
  };
});
vi.mock('react-native-reanimated', () => ({ default: { View: () => null }, Easing: {}, useAnimatedStyle: vi.fn(), useSharedValue: vi.fn(), withTiming: vi.fn() }));
vi.mock('react-native-svg', () => ({ default: () => null, Path: () => null }));
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => true }));
vi.mock('../components/Sign', () => ({ default: () => null }));

/** The styles of the views of a row, the row itself first. */
const draw = (row: ReactElement, pressed = false) => {
  h.pressed = pressed;
  h.styles.length = 0;
  renderToStaticMarkup(row);
  return [...h.styles];
};

it('tints a pressed row once, and a row at rest not at all', () => {
  const tints = (pressed: boolean) =>
    draw(<Row name="Privacy" onPress={vi.fn()} />, pressed).flatMap((style) => (style.backgroundColor ? [style.backgroundColor] : []));
  expect(tints(true)).toEqual([colors.overlay[4]]);
  expect(tints(false)).toEqual([]);
});

it('keeps the place of the SOS button free only when asked', () => {
  expect(draw(<Row name="Ana" sosSpace />)[0]).toHaveProperty('paddingRight', 76);
  expect(draw(<Row name="Ana" />)[0]).not.toHaveProperty('paddingRight');
});

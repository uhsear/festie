/** The arrow of a title button: after the last word of a whole name, beside the text of a cut one, and never cut away. */
// @ts-expect-error -- @types/react-dom is not a mobile dependency; the calls below are typed by usage
import { createRoot } from 'react-dom/client';
import { act, type ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ScreenHeader from '../components/ScreenHeader';

interface TextProps {
  children?: ReactNode;
  numberOfLines?: number;
  accessibilityElementsHidden?: boolean;
  onTextLayout?: (event: { nativeEvent: { lines: unknown[] } }) => void;
}

const h = await vi.hoisted(async () => {
  const { createContext, createElement, useContext, useLayoutEffect } = await import('react');
  const Inside = createContext<TextProps | null>(null);
  const texts = new Set<TextProps>();
  /** For each arrow on the screen: the text that holds it, or null when it stands beside the text. */
  const arrows = new Map<object, TextProps | null>();
  return {
    texts,
    arrows,
    Plain: ({ children }: { children?: ReactNode }) => children ?? null,
    Text: (props: TextProps) => {
      useLayoutEffect(() => {
        texts.add(props);
        return () => void texts.delete(props);
      });
      return createElement(Inside.Provider, { value: props }, props.children);
    },
    Arrow: () => {
      const holder = useContext(Inside);
      useLayoutEffect(() => {
        const key = {};
        arrows.set(key, holder);
        return () => void arrows.delete(key);
      });
      return null;
    },
  };
});

vi.mock('react-native', () => ({ Text: h.Text, View: h.Plain }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: h.Arrow }));
vi.mock('../hooks/useTokens', () => ({
  MAX_FONT_SCALE: 1.4,
  makeStyles: () => () => new Proxy({}, { get: () => ({}) }),
  typeStyle: () => ({}),
  useLargeText: () => false,
  useTokens: () => ({ colors: { text: {} }, iconSize: {}, spacing: {} }),
}));
vi.mock('../contexts/TopBannerContext', () => ({ useHeaderTopInset: () => 0 }));
vi.mock('../components/DisplayWords', () => ({ default: ({ text }: { text: string }) => text }));
vi.mock('../components/AppPressable', () => ({ default: h.Plain }));
vi.mock('../components/InboxBell', () => ({ default: () => null }));

/** The parts make no element, only text, so React needs no more of a page than this. */
function emptyPage() {
  const nothing = () => {};
  const ownerDocument = { nodeType: 9, addEventListener: nothing, createTextNode: (nodeValue: string) => ({ nodeType: 3, nodeValue }) };
  return { nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument, addEventListener: nothing, appendChild: nothing, insertBefore: nothing, removeChild: nothing };
}

let root: { render: (node: ReactNode) => void; unmount: () => void };
const show = (titleLines?: number) => act(() => root.render(<ScreenHeader title="Night Owls" onTitlePress={() => {}} titleLines={titleLines} />));
const hiddenCopy = () => [...h.texts].find((t) => t.accessibilityElementsHidden);
let lines = 1;
/** The phone reports how many lines the whole name needs. */
const needs = (count: number) => {
  lines = count;
  act(() => hiddenCopy()!.onTextLayout!({ nativeEvent: { lines: Array.from({ length: count }) } }));
};
/** Where the arrows that a person sees stand. A text that is cut loses its end, and the arrow with it. */
const seenArrows = () =>
  [...h.arrows.values()]
    .filter((holder) => !holder || (!holder.accessibilityElementsHidden && lines <= holder.numberOfLines!))
    .map((holder) => (holder ? 'in the text' : 'beside the text'));

beforeEach(() => {
  lines = 1;
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('window', { HTMLIFrameElement: class {} });
  root = createRoot(emptyPage());
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

it('keeps the arrow after the last word while the name is whole', () => {
  show();
  needs(2);
  expect(seenArrows()).toEqual(['in the text']);
});

it('puts the arrow beside a name that is cut, and back when the name fits again', () => {
  show();
  needs(3);
  expect(seenArrows()).toEqual(['beside the text']);
  needs(2);
  expect(seenArrows()).toEqual(['in the text']);
});

it('counts the lines on a copy that is never cut', () => {
  show();
  expect(hiddenCopy()!.numberOfLines).toBeUndefined();
});

it('needs no copy for a one-line title, whose arrow always stands beside it', () => {
  show(1);
  expect(hiddenCopy()).toBeUndefined();
  expect(seenArrows()).toEqual(['beside the text']);
});

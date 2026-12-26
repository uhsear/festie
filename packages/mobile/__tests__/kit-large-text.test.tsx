// Three shared parts on a phone of 320 pt at 200 % text, with the real tokens. No layout runs here: a text is cut
// when it has a line limit or a fixed height, or when it stands beside something without shrinking or wrapping.
// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import LiveBadge from '../components/LiveBadge';
import SectionLabel from '../components/SectionLabel';
import SegmentedControl from '../components/SegmentedControl';
import SelectionBar from '../components/admin/SelectionBar';
import { read } from './read-source';

type StyleInput = Record<string, unknown> | StyleInput[] | false | null | undefined;
interface Drawn {
  words: string;
  numberOfLines?: number;
  maxFontSizeMultiplier?: number;
  style: Record<string, unknown>;
}
const h = vi.hoisted(() => ({ texts: [] as unknown[], buttons: [] as unknown[], views: [] as unknown[] }));
vi.mock('react-native', () => {
  const flatten = (style: StyleInput): Record<string, unknown> => (Array.isArray(style) ? Object.assign({}, ...style.map(flatten)) : style || {});
  return {
    AccessibilityInfo: {},
    Platform: { OS: 'ios', select: (of: { ios?: unknown }) => of.ios },
    StyleSheet: { create: (styles: unknown) => styles },
    Text: ({ children, style, ...props }: { children?: ReactNode; style?: StyleInput }) => {
      h.texts.push({ ...props, words: [children].flat().join(''), style: flatten(style) });
      return children ?? null;
    },
    View: ({ children, style }: { children?: ReactNode; style?: StyleInput }) => {
      h.views.push(flatten(style));
      return children ?? null;
    },
    useWindowDimensions: () => ({ width: 320, fontScale: 2 }),
  };
});
vi.mock('react-native-reanimated', () => {
  const View = ({ children }: { children?: ReactNode }) => children ?? null;
  return { default: { View }, SlideInDown: {}, SlideOutDown: {} };
});
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => true }));
vi.mock('../hooks/useHaptics', () => ({ useHaptics: () => ({}) }));
vi.mock('../components/PressableScale', () => ({ default: ({ children }: { children?: ReactNode }) => children ?? null }));
vi.mock('../components/admin/AdminFields', () => ({ ClearButton: () => null }));
vi.mock('../components/Button', () => ({
  default: (props: { label: string }) => {
    h.buttons.push(props);
    return null;
  },
}));

const draw = (part: ReactElement) => {
  h.texts.length = h.buttons.length = h.views.length = 0;
  renderToStaticMarkup(part);
  return h.texts as Drawn[];
};
const expectWhole = (texts: Drawn[]) => {
  for (const { style, numberOfLines, words } of texts) {
    expect(numberOfLines, words).toBeUndefined();
    expect(style, words).not.toHaveProperty('height');
    expect(style, words).not.toHaveProperty('maxHeight');
  }
};

describe('at 320 pt and 200 % text', () => {
  it('SectionLabel wraps, alone and beside its button', () => {
    const [alone] = draw(<SectionLabel>Recent organizer edits on live festivals (12)</SectionLabel>);
    expectWhole([alone!]);
    const [beside] = draw(<SectionLabel action="See all">Recent organizer edits on live festivals</SectionLabel>);
    expectWhole([beside!]);
    expect(beside!.style.flex).toBe(1);
  });

  it('LiveBadge grows no more than the stage chip beside it on the set sheet', () => {
    expect(draw(<LiveBadge status="past" label="Ended" maxScale={1.3} />)).toMatchObject([{ words: 'Ended', maxFontSizeMultiplier: 1.3 }]);
    // The sign of a live set keeps the height of its word.
    draw(<LiveBadge status="live" label="Live" maxScale={1.3} />);
    const capped = Number((h.views as Record<string, unknown>[]).find((v) => v.height && v.justifyContent)?.height);
    draw(<LiveBadge status="live" label="Live" />);
    const free = Number((h.views as Record<string, unknown>[]).find((v) => v.height && v.justifyContent)?.height);
    expect(capped / free).toBeCloseTo(1.3 / 2);
    expect(read('app/set/[setId].tsx')).toMatch(/<LiveBadge [^>]*maxScale=\{MAX_FONT_SCALE\}/);
  });

  it('SelectionBar wraps its count, its note and its buttons', () => {
    const texts = draw(<SelectionBar count={1000} actionLabel="Sign out everywhere" note="You can select up to 100 people." onAction={vi.fn()} onAll={vi.fn()} onClear={vi.fn()} />);
    expect(texts.map((text) => text.words)).toEqual(['1,000 selected', 'You can select up to 100 people.']);
    expectWhole(texts);
    expect(texts[0]!.style.flex).toBe(1);
    expect(h.views.at(-1)).toMatchObject({ flexWrap: 'wrap' });
    const buttons = h.buttons as { label: string; numberOfLines?: number }[];
    expect(buttons.map((button) => button.label)).toEqual(['Sign out everywhere', 'Select all']);
    for (const button of buttons) expect(button.numberOfLines).toBeUndefined();
  });

  it('SegmentedControl stops the growth of its words, so three of them fit in one track', () => {
    const texts = draw(
      <SegmentedControl
        options={['Normal', 'Big clock', 'Clock + widgets'].map((label) => ({ value: label, label }))}
        value="Normal"
        onChange={vi.fn()}
      />,
    );
    expect(texts).toHaveLength(3);
    // At 1.05 these three, the longest of the app, take 266 of the 288 pt (measured in a browser).
    for (const text of texts) expect(text.maxFontSizeMultiplier).toBeLessThanOrEqual(1.05);
  });
});

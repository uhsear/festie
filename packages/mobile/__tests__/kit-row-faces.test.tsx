// What a Row, a StatusWord and a FaceStack of the phone say and do. The looks are in the stories of the web twins.
import { readFileSync } from 'node:fs';
// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { spacing } from '@festie/shared/tokens';
import FaceStack from '../components/FaceStack';
import Row from '../components/Row';
import StatusWord from '../components/StatusWord';

interface Press {
  onPress: () => void;
  disabled?: boolean;
  accessibilityRole: string;
  accessibilityLabel?: string;
  accessibilityState: { checked?: boolean; selected?: boolean; expanded?: boolean; disabled?: boolean };
}
const h = vi.hoisted(() => ({
  presses: [] as unknown[],
  views: [] as { accessibilityLabel?: string; style?: unknown }[],
  screen: { width: 390, fontScale: 1 },
  push: vi.fn(),
}));
vi.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  Text: ({ children }: { children?: ReactNode }) => children ?? null,
  View: (props: { children?: ReactNode; accessibilityLabel?: string }) => {
    h.views.push(props);
    return props.children ?? null;
  },
  useWindowDimensions: () => h.screen,
}));
vi.mock('react-native-reanimated', () => ({
  default: { View: ({ children }: { children?: ReactNode }) => children ?? null },
  Easing: { bezier: () => null },
  useAnimatedStyle: () => ({}),
  useSharedValue: (value: number) => ({ value }),
  withTiming: (value: number) => value,
}));
vi.mock('react-native-svg', () => ({ default: ({ children }: { children?: ReactNode }) => children ?? null, Path: () => null }));
vi.mock('expo-router', () => ({ useRouter: () => ({ push: h.push }) }));
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => true }));
vi.mock('../hooks/useTokens', () => {
  const token: object = new Proxy({}, { get: (_, key) => (key === 'lineHeight' ? 18 : key === 'coralStrong' ? 'red' : token) });
  return { makeStyles: () => () => token, typeStyle: () => ({}), useTokens: () => token };
});
vi.mock('../components/Sign', () => ({ default: ({ name }: { name: string }) => `[${name}]` }));
vi.mock('../components/StageName', () => ({ StageRail: ({ color }: { color: string }) => `[${color} rail]` }));
vi.mock('../components/Avatar',() => ({ default: () => '[face]', FaceCount: ({ children }: { children: string }) => children }));
vi.mock('../components/AppPressable', () => ({
  default: (props: { children: (state: { pressed: boolean }) => ReactNode }) => {
    h.presses.push(props);
    return props.children({ pressed: false });
  },
}));

const source = (file: string) => readFileSync(new URL(`../components/${file}`, import.meta.url), 'utf8');
const draw = (node: ReactElement) => {
  h.presses.length = 0;
  h.views.length = 0;
  const words: string = renderToStaticMarkup(node);
  return { words, presses: h.presses as Press[] };
};
beforeEach(() => h.push.mockClear());

describe('Row', () => {
  it('opens its page and shows the arrow only then', () => {
    const page = draw(<Row name="Offline" to="/settings/offline" />);
    expect(page.words).toBe('Offline[chevron-right]');
    page.presses[0]!.onPress();
    expect(h.push).toHaveBeenCalledWith('/settings/offline');
    expect(draw(<Row name="Ana" onPress={vi.fn()} />).words).toBe('Ana');
    expect(draw(<Row name="Phone" />).presses).toHaveLength(0);
  });

  it('is a link with its own sign when it leaves the app', () => {
    const web = draw(<Row name="Terms" opens="web" onPress={vi.fn()} />);
    expect(web.words).toBe('Terms[external-link]');
    expect(web.presses[0]!.accessibilityRole).toBe('link');
  });

  it('is a check box in the select form and says its other states', () => {
    const select = draw(<Row name="Ana" selected onPress={vi.fn()} />).presses[0]!;
    expect(select.accessibilityRole).toBe('checkbox');
    expect(select.accessibilityState.checked).toBe(true);
    expect(draw(<Row name="Dates" expanded onPress={vi.fn()} />).presses[0]!.accessibilityState.expanded).toBe(true);
    const chosen = draw(<Row name="English" chosen onPress={vi.fn()} />);
    expect(chosen.words).toBe('English[check]');
    expect(chosen.presses[0]!.accessibilityState.selected).toBe(true);
    expect(draw(<Row name="Tent" waiting />).words).toContain('Not sent yet');
  });

  it('keeps the button beside the words outside its own press area', () => {
    const row = draw(<Row name="Ana" onPress={vi.fn()} action="Find" />);
    expect(row.words).toBe('AnaFind');
    expect(row.presses).toHaveLength(1);
  });

  it('speaks its label in place of its words, and shows the words', () => {
    const row = draw(<Row name="Mesa" end="1,550 ft" label="Guide me to Mesa, 1,550 feet, bear right" onPress={vi.fn()} />);
    expect(row.words).toBe('Mesa1,550 ft');
    expect(row.presses[0]!.accessibilityLabel).toBe('Guide me to Mesa, 1,550 feet, bear right');
    expect(draw(<Row name="Mesa" onPress={vi.fn()} />).presses[0]!.accessibilityLabel).toBeUndefined();
  });

  it('has a red rail for a person who needs help, and for nobody else', () => {
    expect(draw(<Row name="Ana" second="Needs help" help />).words).toBe('[red rail]AnaNeeds help');
    expect(draw(<Row name="Ben" />).words).toBe('Ben');
  });

  it('drops its end under the name when large text leaves too little room beside it', () => {
    // No layout runs here: the words ask for a width, and the end wraps when it does not fit beside that.
    const asked = (fontScale: number) => {
      h.screen.fontScale = fontScale;
      draw(<Row name="Mesa" end="1,550 ft" onPress={vi.fn()} />);
      return h.views.flatMap((v) => [v.style].flat() as ({ flexBasis?: unknown } | null)[]).map((s) => s?.flexBasis).find((width) => typeof width === 'number');
    };
    expect(asked(1)).toBe(130);
    expect(asked(2)).toBe(195);
    h.screen.fontScale = 1;
  });

  it('gives a stage rail at the start the height of the row', () => {
    // The rail stretches across its parent, so it has a height only inside a row. No layout runs here: read the style.
    const lead = /\n {2}lead: \{([^}]*)\}/.exec(source('Row.tsx'))?.[1];
    expect(lead).toContain("alignSelf: 'stretch'");
    expect(lead).toContain("flexDirection: 'row'");
  });
});

describe('StatusWord', () => {
  it('has a sign for done and failed, and none for a time', () => {
    expect(draw(<StatusWord kind="failed">Not sent</StatusWord>).words).toBe('[circle-alert]Not sent');
    expect(draw(<StatusWord kind="done">Sent</StatusWord>).words).toBe('[check]Sent');
    expect(draw(<StatusWord kind="soon">In 25m</StatusWord>).words).toBe('In 25m');
  });

  it('draws live from the live tokens, never coral', () => {
    const src = source('StatusWord.tsx');
    expect(src).toMatch(/liveDot: \{\s*backgroundColor: t\.colors\.live\.fill,/);
    expect(src).toContain('liveInk: { color: t.colors.live.text }');
    expect(src).not.toContain('accent.coral');
  });
});

describe('Avatar', () => {
  it('has room for its ring in the crew row, because the scroll view cuts what stands above its content', () => {
    const ring = Number(/boxShadow: `0 0 0 (\d)px \$\{borderColor\}`/.exec(source('Avatar.tsx'))?.[1]);
    const space = Number(/\n {2}face: \{[^}]*paddingTop: t\.spacing\[(\d)\]/.exec(source('crew/CrewFacesRow.tsx'))?.[1]);
    expect(spacing[space as keyof typeof spacing]).toBeGreaterThanOrEqual(ring);
  });
});

describe('FaceStack', () => {
  it('draws four people as two faces and +2, and speaks all four names', () => {
    const people = ['Ana', 'Ben', 'Cem', 'Dee'].map((name) => ({ name }));
    expect(draw(<FaceStack people={people} />).words).toBe('[face][face]+2');
    expect(h.views.map((v) => v.accessibilityLabel)).toContain('Ana, Ben, Cem and Dee');
  });
});

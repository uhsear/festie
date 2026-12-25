// The role, the state and the answer of the phone's loose choices: ChoiceChip and Pager.
// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ChoiceChip from '../components/ChoiceChip';
import Pager from '../components/Pager';

interface Press {
  onPress: () => void;
  disabled?: boolean;
  accessibilityRole: string;
  accessibilityLabel: string;
  accessibilityState: { checked?: boolean; selected?: boolean; disabled?: boolean };
}
const h = vi.hoisted(() => ({
  presses: [] as unknown[],
  select: vi.fn(),
  host: ({ children }: { children?: ReactNode }) => children ?? null,
}));
vi.mock('react-native', () => ({ Text: h.host, View: h.host, useWindowDimensions: () => ({ width: 390 }) }));
vi.mock('react-native-svg', () => ({ default: () => '[sign]', Path: () => null }));
vi.mock('../hooks/useTokens', async () => {
  const { colors } = await import('@festie/shared/tokens');
  return { MAX_FONT_SCALE: 1, makeStyles: () => () => ({}), typeStyle: () => ({}), useTokens: () => ({ colors, iconSize: {} }) };
});
vi.mock('../hooks/useHaptics', () => ({ useHaptics: () => ({ select: h.select }) }));
vi.mock('../components/PressableScale', () => ({
  default: (props: { children?: ReactNode }) => {
    h.presses.push(props);
    return props.children ?? null;
  },
}));

const draw = (node: ReactElement) => {
  h.presses.length = 0;
  const words: string = renderToStaticMarkup(node);
  return { words, presses: h.presses as Press[] };
};
const onChange = vi.fn();
beforeEach(() => {
  onChange.mockClear();
  h.select.mockClear();
});

describe('ChoiceChip', () => {
  it.each([
    ['one', false, 'radio', { checked: false, disabled: false }, [[true]]],
    ['one', true, 'radio', { checked: true, disabled: false }, []],
    ['many', false, 'button', { selected: false, disabled: false }, [[true]]],
    ['many', true, 'button', { selected: true, disabled: false }, [[false]]],
    ['link', false, 'link', { selected: false, disabled: false }, [[true]]],
    ['link', true, 'link', { selected: true, disabled: false }, []],
  ] as const)('%s, chosen %s: role, state and what a tap reports', (kind, chosen, role, state, answers) => {
    const chip = draw(<ChoiceChip kind={kind} label="4 hours" chosen={chosen} onChange={onChange} />).presses[0]!;
    expect(chip.accessibilityRole).toBe(role);
    expect(chip.accessibilityState).toEqual(state);
    chip.onPress();
    expect(onChange.mock.calls).toEqual(answers);
    expect(h.select).toHaveBeenCalledTimes(answers.length);
  });

  it('takes the answer back on a second tap only when it is clearable', () => {
    draw(<ChoiceChip kind="one" clearable label="Going" chosen onChange={onChange} />).presses[0]!.onPress();
    expect(onChange.mock.calls).toEqual([[false]]);
  });

  it('shows a check beside a chosen one of many only, and says both lines', () => {
    expect(draw(<ChoiceChip kind="many" label="Fri" chosen onChange={onChange} />).words).toBe('[sign]Fri\u00A0');
    expect(draw(<ChoiceChip kind="one" label="Fri" chosen onChange={onChange} />).words).toBe('Fri\u00A0');
    const two = draw(<ChoiceChip kind="one" label="Fri" second="Dec 25" chosen disabled onChange={onChange} />);
    expect(two.words).toBe('Fri\u00A0Dec 25\u00A0');
    expect(two.presses[0]).toMatchObject({ accessibilityLabel: 'Fri, Dec 25', disabled: true });
  });
});

describe('Pager', () => {
  it('has an arrow, a named dot for each page, and an arrow that stops at the end', () => {
    const onGo = vi.fn();
    const { presses } = draw(<Pager noun="card" count={3} index={2} onGo={onGo} pageLabel={(i) => `Top stage, card ${i + 1} of 3`} />);
    expect(presses.map((p) => p.accessibilityLabel)).toEqual([
      'Previous card',
      'Top stage, card 1 of 3',
      'Top stage, card 2 of 3',
      'Top stage, card 3 of 3',
      'Next card',
    ]);
    expect(presses[3]!.accessibilityState.selected).toBe(true);
    expect(presses[4]!.disabled).toBe(true);
    for (const i of [0, 1, 3]) presses[i]!.onPress();
    expect(onGo.mock.calls).toEqual([[1], [0]]);
  });

  it('draws nothing for one page, and words in place of the dots for many', () => {
    expect(draw(<Pager noun="card" count={1} index={0} onGo={() => {}} />).presses).toHaveLength(0);
    const many = draw(<Pager noun="card" count={1000} index={11} onGo={() => {}} />);
    expect(many.presses).toHaveLength(2);
    expect(many.words).toContain('12 of 1000');
  });
});

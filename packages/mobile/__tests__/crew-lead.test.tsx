// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import CrewLead from '../components/crew/CrewLead';

// Each host part becomes a tag that shows the props the tests read.
const host = vi.hoisted(() => ({
  part:
    (tag: string) =>
    ({ children, accessibilityRole, accessibilityLabel, accessibilityElementsHidden }: Record<string, unknown>) =>
      createElement(tag, { role: accessibilityRole, 'aria-label': accessibilityLabel, 'aria-hidden': accessibilityElementsHidden } as object, children as ReactNode),
}));

vi.mock('react-native', () => ({ Platform: { OS: 'ios' }, Text: host.part('span'), View: host.part('div') }));
vi.mock('react-native-reanimated', () => ({
  default: { View: host.part('div') },
  FadeIn: { duration: () => undefined },
  LayoutAnimationConfig: ({ children }: { children?: ReactNode }) => children,
}));
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => false }));
vi.mock('../hooks/useTokens', () => {
  const token: object = new Proxy({}, { get: () => token });
  return { makeStyles: () => () => token, typeScaleCap: () => undefined, typeStyle: () => ({}) };
});
vi.mock('../components/DisplayWords', () => ({ default: ({ text }: { text: string }) => text }));
vi.mock('../components/Sign', () => ({ default: () => null }));
vi.mock('../components/IconButton', () => ({ default: ({ label }: { label: string }) => createElement('button', { 'aria-label': label }) }));

const html = (props: Parameters<typeof CrewLead>[0]): string => renderToStaticMarkup(createElement(CrewLead, props));

describe('CrewLead on the phone', () => {
  it('has its title as a header outside the menu button, which speaks the name', () => {
    const page = html({ title: 'Ferris wheel', tag: 'Next meeting point', figure: '8:00 PM', unit: 'in 49 min', onMenu: () => {} });
    expect(page.match(/role="header"/g)).toHaveLength(1);
    expect(page).toContain('<span role="header" aria-label="Ferris wheel">Ferris wheel</span>');
    expect(page).toContain('<button aria-label="More for Ferris wheel"></button>');
    expect(page).toMatch(/Next meeting point.*8:00 PM.*in 49 min/);
  });

  it('makes the figure the header when it is the whole answer', () => {
    expect(html({ figure: 'All settled up' })).toContain('<span role="header">All settled up</span>');
  });

  it('puts a plain line and the words beside the faces into a Text, which React Native needs', () => {
    const page = html({ title: 'Where do you meet?', facts: 'Drop a pin.', people: { faces: createElement('i'), words: 'jordan will be there' } });
    expect(page).toContain('<span>Drop a pin.</span>');
    expect(page).toContain('<div aria-hidden="true"><i></i></div><span>jordan will be there</span>');
  });

  it('hides the sign from screen readers', () => {
    expect(html({ title: 'Ferris wheel', sign: createElement('i') })).toContain('<div aria-hidden="true"><i></i></div>');
  });
});

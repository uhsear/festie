// @ts-expect-error -- @types/react-dom is not a mobile dependency; the calls below are typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement, type ReactElement, type ReactNode } from 'react';
import { FESTIE_ICON_TAB_STROKE } from '@festie/shared/brand';
import { PROVIDER_MARKS } from '@festie/shared/brand/providerMarks';
import { SIGNS } from '@festie/shared/brand/signs';
import FestieIcon from '../components/FestieIcon';
import ProviderMark from '../components/ProviderMark';
import Sign from '../components/Sign';
import { read } from './read-source';

vi.mock('react-native-svg', () => {
  const part = (tag: string) =>
    function Part({ children, accessible: _accessible, accessibilityElementsHidden, importantForAccessibility, ...rest }: Record<string, unknown>) {
      const hidden = accessibilityElementsHidden ? importantForAccessibility : undefined;
      return createElement(tag, { ...rest, 'data-hidden': hidden }, children as ReactNode);
    };
  return { default: part('svg'), Path: part('path') };
});

const draw = (el: ReactElement): string => renderToStaticMarkup(el);

describe('Sign', () => {
  it('draws every path of its name in one ink and is hidden from screen readers', () => {
    const out = draw(<Sign name="share-2" size={20} color="#fff" />);
    expect(out.match(/<path/g)).toHaveLength(SIGNS['share-2'].length);
    expect(out).toContain('width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.75"');
    expect(out).toContain('data-hidden="no-hide-descendants"');
  });

  it('fills the shape when it is chosen', () => {
    expect(draw(<Sign name="bell" size={20} color="#fff" filled />)).toContain('fill="#fff"');
  });
});

describe('FestieIcon', () => {
  it('has the weight of the other signs, and the heavier one only in the tab bar', () => {
    expect(draw(<FestieIcon name="meet" size={20} color="#fff" />)).toContain('stroke-width="1.75"');
    expect(draw(<FestieIcon name="crew" size={20} color="#fff" strokeWidth={FESTIE_ICON_TAB_STROKE} />)).toContain('stroke-width="2"');
    expect(read('app/(tabs)/_layout.web.tsx')).toContain('strokeWidth={FESTIE_ICON_TAB_STROKE}');
  });
});

describe('ProviderMark', () => {
  it('keeps the four colours of Google and gives Apple and Discord the ink of the row', () => {
    const google = draw(<ProviderMark provider="google" size={20} color="#fff" />);
    for (const { fill } of PROVIDER_MARKS.google.parts) expect(google).toContain(`fill="${fill}"`);
    expect(google).not.toContain('#fff');
    for (const provider of ['apple', 'discord'] as const) {
      expect(draw(<ProviderMark provider={provider} size={20} color="#fff" />)).toContain('fill="#fff"');
    }
  });
});

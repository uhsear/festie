// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import Avatar from '../components/Avatar';

const images = vi.hoisted(() => [] as { source: { uri: string }; fadeDuration?: number; onLoad?: () => void }[]);

vi.mock('react-native', () => ({
  View: ({ children }: { children?: ReactNode }) => children ?? null,
  Text: ({ children }: { children?: ReactNode }) => children ?? null,
  Image: (props: (typeof images)[number]) => {
    images.push(props);
    return '[photo]';
  },
}));
vi.mock('../hooks/useTokens', () => {
  const token: object = new Proxy({}, { get: () => token });
  return { makeStyles: () => () => token, typeStyle: () => ({}), useTokens: () => token };
});

describe('Avatar photo loading', () => {
  it('shows the initials under a photo that has not loaded, and not again once it has', () => {
    const render = () => renderToStaticMarkup(<Avatar name="Ada Lovelace" image="https://example.test/ada.jpg" />);
    expect(render()).toBe('AL[photo]');
    // Android's default 300 ms fade would start as onLoad removes the initials, showing a bare disc.
    expect(images.at(-1)?.fadeDuration).toBe(0);
    images.at(-1)?.onLoad?.();
    expect(render()).toBe('[photo]');
  });

  it('loads the site-relative photo path the server sends from the Festie origin', () => {
    renderToStaticMarkup(<Avatar name="Ada Lovelace" image="/uploads/avatars/u1.webp?v=3" />);
    expect(images.at(-1)?.source.uri).toBe('https://festie.us/uploads/avatars/u1.webp?v=3');
  });
});

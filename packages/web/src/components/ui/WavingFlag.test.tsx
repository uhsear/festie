import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { FESTIE_MARK_PATH } from '@festie/shared/brand/festieMark';
import WavingFlag from './WavingFlag';

const env = vi.hoisted(() => ({ reduced: false }));
vi.mock('../../lib/reducedMotion', () => ({ prefersReducedMotion: () => env.reduced }));

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
});
afterEach(() => {
  vi.useRealTimers();
  env.reduced = false;
  document.documentElement.removeAttribute('data-low-power');
});

/** Waits for the chunk too, which no fake timer drives. */
async function shown() {
  const view = render(<WavingFlag />);
  const flag = view.container.firstElementChild!;
  expect(flag).toHaveClass('invisible');
  await wait(299);
  expect(flag).toHaveClass('invisible');
  await wait(1);
  expect(flag).not.toHaveClass('invisible');
  await act(() => import('../../lib/waveFlag'));
  await wait(900);
  return { ...view, path: view.container.querySelector('path')! };
}

describe('WavingFlag', () => {
  it('shows after 300 ms, waves, and stops when the page is there', async () => {
    const { path, unmount } = await shown();
    const first = path.getAttribute('d');
    expect(first).not.toBe(FESTIE_MARK_PATH);
    await wait(200);
    const second = path.getAttribute('d');
    expect(second).not.toBe(first);
    unmount();
    await wait(200);
    expect(path.getAttribute('d')).toBe(second);
  });

  it('stands still with reduced motion', async () => {
    env.reduced = true;
    const { path } = await shown();
    expect(path).toHaveAttribute('d', FESTIE_MARK_PATH);
  });

  it('stands still in low-power mode', async () => {
    document.documentElement.setAttribute('data-low-power', '');
    const { path } = await shown();
    expect(path).toHaveAttribute('d', FESTIE_MARK_PATH);
  });

  it('stands still again after a minute', async () => {
    const { path } = await shown();
    await wait(60_000);
    expect(path).toHaveAttribute('d', FESTIE_MARK_PATH);
  });
});

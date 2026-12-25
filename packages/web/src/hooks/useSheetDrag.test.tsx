import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { duration, durationSpatial } from '@festie/shared/tokens';
import sosDock from '../components/layout/SosDock.tsx?raw';
import Sheet from '../components/ui/Sheet';
import { pickRest, releaseSpeed, springPath } from './useSheetDrag';

const FRAME_MS = 1000 / 60;

describe('springPath', () => {
  it('goes from where the sheet is to its place and stays within 2 px of it after 350 ms', () => {
    const path = springPath(456, 0, 0);
    expect(path[0]).toBeGreaterThan(430);
    expect(path.at(-1)).toBe(0);
    expect(path.slice(Math.ceil(350 / FRAME_MS)).every((y) => Math.abs(y) < 2)).toBe(true);
  });

  it('starts at the speed of the throw, so the sheet does not stall when the finger leaves', () => {
    // 2 px per ms is 33 px in a frame.
    expect(springPath(422, 810, 2)[0]! - 422).toBeGreaterThan(30);
    expect(springPath(422, 0, -2)[0]! - 422).toBeLessThan(-30);
  });
});

describe('pickRest', () => {
  const rests = [0, 422, 810];
  it.each([
    ['a slow release goes to the nearest place', 560, 0, 422],
    ['past half of the way down a slow release closes', 640, 0, 810],
    ['a release that still moves looks 150 ms ahead', 560, 0.45, 810],
    ['a flick down from half closes, however short', 432, 0.6, 810],
    ['a flick down from full goes one place, however hard', 60, 6, 422],
    ['a flick up turns a sheet round that was on its way out', 600, -0.6, 422],
    ['a flick up past the top comes back to full', -20, -3, 0],
  ])('%s', (_name, y, speed, rest) => {
    expect(pickRest(y, speed, rests)).toBe(rest);
  });
});

describe('releaseSpeed', () => {
  it('reads the flick at the end of a slow pull, not the average', () => {
    const slow = Array.from({ length: 20 }, (_, i) => ({ y: i, at: i * 40 }));
    const flick = [1, 2, 3, 4].map((i) => ({ y: 19 + i * 20, at: 760 + i * 16 }));
    expect(releaseSpeed([...slow, ...flick], 824)).toBeGreaterThan(0.9);
  });

  it('is 0 for a finger that stopped before it let go', () => {
    expect(releaseSpeed([{ y: 0, at: 0 }, { y: 200, at: 50 }], 200)).toBe(0);
    expect(releaseSpeed([{ y: 0, at: 0 }, { y: 200, at: 50 }], 95)).toBe(0);
    expect(releaseSpeed([{ y: 0, at: 0 }, { y: 200, at: 50 }], 66)).toBe(4);
  });
});

describe('a sheet under the finger', () => {
  const dismissed = vi.fn();

  function Harness({ reopens = true }: { reopens?: boolean }) {
    const [open, setOpen] = useState(true);
    return (
      <>
        <button type="button">Page</button>
        <Sheet
          open={open}
          onOpenChange={(next) => {
            if (!next) dismissed();
            if (!next || reopens) setOpen(next);
          }}
          title="Pending changes"
        >
          <button type="button">Body</button>
        </Sheet>
      </>
    );
  }

  const sheet = () => screen.getByRole('dialog');
  // The browser shortens `0px 0px` to `0px`.
  const y = () => parseFloat(sheet().style.translate.split(' ')[1] ?? '0');
  const scrim = () => Number(document.querySelector<HTMLElement>('[data-sheet-overlay]')!.style.opacity);
  const finger = (type: 'Down' | 'Move' | 'Up' | 'Cancel', clientY: number, on: Element = sheet(), clientX = 60) =>
    fireEvent[`pointer${type}`](on, { pointerId: 1, button: 0, buttons: type === 'Up' ? 0 : 1, clientX, clientY });
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    dismissed.mockClear();
    HTMLElement.prototype.setPointerCapture = vi.fn();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('follows from the place where the press became a drag, and dims the scrim with it', async () => {
    render(<Harness />);
    await wait(600);
    finger('Down', 100);
    finger('Move', 106);
    expect(y()).toBe(0);
    finger('Move', 110);
    expect(y()).toBe(0);
    finger('Move', 110 + window.innerHeight / 4);
    expect(y()).toBeCloseTo(window.innerHeight / 4);
    expect(scrim()).toBeCloseTo(0.75);
  });

  it('follows at a fifth of the way above its top', async () => {
    render(<Harness />);
    await wait(600);
    finger('Down', 300);
    finger('Move', 290);
    finger('Move', 190);
    expect(y()).toBeCloseTo(-20);
  });

  it('goes home after a cancelled touch, and a drag presses no button', async () => {
    render(<Harness />);
    await wait(600);
    const pressed = vi.fn();
    screen.getByRole('button', { name: 'Close' }).addEventListener('click', pressed);
    finger('Down', 100);
    finger('Move', 110);
    finger('Move', 700);
    finger('Cancel', 700);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(pressed).not.toHaveBeenCalled();
    await wait(600);
    expect(dismissed).toHaveBeenCalledTimes(1);
  });

  it('leaves a sideways move and a scrolled body to the browser', async () => {
    render(<Harness />);
    await wait(600);
    finger('Down', 100);
    finger('Move', 103, sheet(), 90);
    finger('Move', 300, sheet(), 90);
    expect(y()).toBe(0);
    finger('Up', 300);

    const inBody = screen.getByRole('button', { name: 'Body' });
    inBody.parentElement!.scrollTop = 40;
    finger('Down', 100, inBody);
    finger('Move', 120, inBody);
    finger('Move', 300, inBody);
    expect(y()).toBe(0);
    finger('Up', 300, inBody);

    inBody.parentElement!.scrollTop = 0;
    finger('Down', 100, inBody);
    finger('Move', 120, inBody);
    finger('Move', 300, inBody);
    expect(y()).toBe(180);
  });

  it('stops the browser scroll for the first move of a drag, not for a scroll', async () => {
    render(<Harness />);
    await wait(600);
    const inBody = screen.getByRole('button', { name: 'Body' });
    const touch = (clientY: number) => {
      const touches = [{ clientX: 60, clientY }];
      return !fireEvent.touchMove(inBody, { cancelable: true, touches, changedTouches: touches });
    };
    finger('Down', 100, inBody);
    expect(touch(98)).toBe(false);
    expect(touch(102)).toBe(true);
    finger('Up', 102, inBody);
    expect(touch(110)).toBe(false);
  });

  it('clears the screen in durationSpatial.med after a close without a throw', async () => {
    render(<Harness />);
    await wait(600);
    const animate = vi.spyOn(Element.prototype, 'animate');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    const [frames, timing] = animate.mock.calls[animate.mock.contexts.indexOf(sheet())]!;
    expect((timing as { duration: number }).duration).toBeCloseTo(durationSpatial.med);
    expect((frames as { translate: string[] }).translate.at(-1)).toBe(`0px ${window.innerHeight}px`);
  });

  it('is caught on its way out without a remount, and stays', async () => {
    render(<Harness />);
    await wait(600);
    const before = sheet();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(before).toHaveAttribute('data-state', 'closed');
    const page = screen.getByRole('button', { name: 'Page', hidden: true });
    vi.spyOn(before, 'getBoundingClientRect').mockReturnValue({ top: 300 } as DOMRect);
    finger('Down', 500, page);
    finger('Move', 480, page);
    expect(sheet()).toBe(before);
    expect(before).toHaveAttribute('data-state', 'open');
    finger('Move', -400, page);
    finger('Up', -400, page);
    await wait(1000);
    expect(sheet()).toBe(before);
    expect(y()).toBe(0);
  });

  it('leaves all the same when its parent does not open it again, or when the finger only taps', async () => {
    const { unmount } = render(<Harness reopens={false} />);
    await wait(600);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    let page = screen.getByRole('button', { name: 'Page', hidden: true });
    vi.spyOn(sheet(), 'getBoundingClientRect').mockReturnValue({ top: 300 } as DOMRect);
    finger('Down', 500, page);
    finger('Move', 480, page);
    await wait(400);
    expect(screen.queryByRole('dialog')).toBeNull();
    unmount();

    render(<Harness />);
    await wait(600);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    page = document.body;
    vi.spyOn(sheet(), 'getBoundingClientRect').mockReturnValue({ top: 300 } as DOMRect);
    finger('Down', 500, page);
    finger('Up', 500, page);
    await wait(400);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('on its way out holds still under a press, but not over the SOS button', async () => {
    render(<><Harness /><section aria-label="SOS"><button type="button">SOS</button></section></>);
    await wait(600);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    vi.spyOn(sheet(), 'getBoundingClientRect').mockReturnValue({ top: 300 } as DOMRect);
    finger('Down', 500, screen.getByRole('button', { name: 'Page', hidden: true }));
    await wait(1000);
    expect(sheet()).toBeInTheDocument();
    finger('Up', 500, document.body);
    finger('Down', 500, screen.getByRole('button', { name: 'SOS', hidden: true }));
    await wait(400);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(sosDock).toContain('<section aria-label="SOS"');
  });

  it('on its way out is not caught by a finger that moves on the SOS button', async () => {
    render(<><Harness /><section aria-label="SOS"><button type="button">SOS</button></section></>);
    await wait(600);
    const leaving = sheet();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    vi.spyOn(leaving, 'getBoundingClientRect').mockReturnValue({ top: 300 } as DOMRect);
    const sos = screen.getByRole('button', { name: 'SOS', hidden: true });
    finger('Down', 500, sos);
    finger('Move', 480, sos);
    expect(leaving).toHaveAttribute('data-state', 'closed');
    expect(HTMLElement.prototype.setPointerCapture).not.toHaveBeenCalled();
    await wait(400);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('on its way out leaves a press on another open sheet to that sheet', async () => {
    const caught = vi.fn();
    const sheets = (upper: boolean) => (
      <>
        <Sheet open onOpenChange={() => {}} title="Lower">Set</Sheet>
        <Sheet open={upper} onOpenChange={caught} title="Upper">Artist</Sheet>
      </>
    );
    const { rerender } = render(sheets(true));
    await wait(600);
    const [lower, upper] = ['Lower', 'Upper'].map((title) => screen.getByText(title).closest<HTMLElement>('[data-sheet]')!) as [HTMLElement, HTMLElement];
    rerender(sheets(false));
    vi.spyOn(upper, 'getBoundingClientRect').mockReturnValue({ top: 300 } as DOMRect);
    finger('Down', 500, lower);
    finger('Move', 510, lower);
    finger('Move', 610, lower);
    expect(lower.style.translate).toBe('0px 100px');
    expect(caught).not.toHaveBeenCalled();
    await wait(400);
    expect(upper).not.toBeInTheDocument();
    expect(lower.style.translate).toBe('0px 100px');
  });

  it('comes back when its parent keeps it open after a dismiss', async () => {
    render(<Sheet open onOpenChange={() => {}} title="Pending changes">Body</Sheet>);
    await wait(600);
    fireEvent.pointerDown(sheet(), { pointerId: 1, button: 0, buttons: 1, clientY: 100 });
    finger('Move', 110);
    finger('Move', 700);
    await wait(100);
    finger('Up', 700);
    await wait(1200);
    expect(sheet()).toHaveAttribute('data-state', 'open');
    expect(y()).toBe(0);
  });

  it('with reduced motion follows the finger, then goes straight to its place while the scrim fades', async () => {
    const media = window.matchMedia('');
    vi.stubGlobal('matchMedia', (query: string) => ({ ...media, matches: query.includes('reduce') }));
    const animate = vi.spyOn(Element.prototype, 'animate');
    render(<Harness />);
    expect(y()).toBe(0);
    await wait(200);
    finger('Down', 100);
    finger('Move', 110);
    finger('Move', 210);
    expect(y()).toBe(100);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(y()).toBe(window.innerHeight);
    expect(animate.mock.contexts).not.toContain(sheet());
    expect(animate.mock.calls.every(([, timing]) => (timing as { duration: number }).duration === duration.fast)).toBe(true);
    await wait(duration.fast);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('stands on the software keyboard while a field in it has the caret', async () => {
    const view = Object.assign(new EventTarget(), { height: window.innerHeight, offsetTop: 0, scale: 1 });
    vi.stubGlobal('visualViewport', view);
    Element.prototype.scrollIntoView = vi.fn();
    render(<Sheet open onOpenChange={() => {}} title="Note"><textarea aria-label="Note" /></Sheet>);
    await wait(600);
    act(() => screen.getByRole('textbox').focus());
    view.height -= 300;
    view.dispatchEvent(new Event('resize'));
    expect(sheet().style.bottom).toBe('300px');
    expect(sheet().style.maxHeight).toBe(`${window.innerHeight - 332}px`);
    view.height += 300;
    view.dispatchEvent(new Event('resize'));
    expect(sheet().style.bottom).toBe('');
  });
});

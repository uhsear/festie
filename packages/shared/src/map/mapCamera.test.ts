// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { describe, expect, it } from 'vitest';
import type { Box } from '../utils/mapLayout';
import { freePadding, homeView } from './mapCamera';

const HOME = { bounds: [[-81.41, 28.52], [-81.39, 28.54]] as [[number, number], [number, number]], center: null };
const header = (w: number): Box => ({ l: 0, t: 0, r: w, b: 90 });
/** The dock of a wide screen: 12 px from the left and the bottom. */
const panel = (h: number, tall: number, wide = 360): Box => ({ l: 12, t: h - 12 - tall, r: 12 + wide, b: h - 12 });

describe('the free part of the screen', () => {
  it.each([
    [768, 1024, 160], [768, 1024, 300], [820, 1180, 340], [1024, 1366, 400], [1280, 800, 160], [1280, 800, 700],
  ])('%i x %i: a panel %i px high keeps the festival at its right', (w, h, tall) => {
    const covers = [header(w), panel(h, tall)];
    const free = freePadding({ w, h }, covers);
    expect(free).toEqual({ top: 90, bottom: 12, left: 380, right: 16 });
    expect(homeView(HOME, { w, h }, covers)!.padding.left).toBeGreaterThanOrEqual(380);
  });

  it('the narrow panel of a low screen counts too', () => {
    expect(freePadding({ w: 844, h: 390 }, [panel(390, 100, 320)]).left).toBe(340);
  });

  it('a phone keeps its full width: the dock is at the bottom, and buttons and notes are no panel', () => {
    const dock: Box = { l: 8, t: 620, r: 382, b: 844 };
    const locate: Box = { l: 326, t: 560, r: 374, b: 608 };
    const note: Box = { l: 14, t: 580, r: 220, b: 608 };
    expect(freePadding({ w: 390, h: 844 }, [header(390), dock, locate, note])).toEqual({ top: 90, bottom: 224, left: 16, right: 16 });
  });
});

import { describe, it, expect } from 'vitest';
import { colors } from './colors';
import { colorsDaylight } from './colorsDaylight';

/**
 * WCAG contrast guard for the design tokens.
 *
 * These tokens are the single source of truth for both web and mobile, so a
 * contrast regression here ships everywhere. This test recomputes the ratio for
 * every intended text-on-surface and semantic pairing from the token VALUES, so
 * lightening `text.muted` or darkening a surface fails CI before it can regress
 * the deployed UI. Thresholds: 4.5:1 for normal body text, 3.0:1 for large text
 * / icons / UI components (WCAG 2.1 AA).
 *
 * Semi-transparent surfaces are composited over `bg.primary` (the base ground)
 * to get the effective colour a user actually sees.
 */

const BASE = colors.bg.primary;

function toRgb(c: string): [number, number, number] {
  if (c.startsWith('#')) {
    const h = c.replace('#', '');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const m = c.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)/i)!;
  const rgb: [number, number, number] = [+m[1]!, +m[2]!, +m[3]!];
  const a = m[4] === undefined ? 1 : +m[4]!;
  if (a >= 1) return rgb;
  const base = toRgb(BASE);
  return rgb.map((ch, i) => Math.round(ch * a + base[i]! * (1 - a))) as [number, number, number];
}

function luminance(c: string): number {
  const [r, g, b] = toRgb(c).map((ch) => {
    const s = ch / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(fg: string, bg: string): number {
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
  return (hi! + 0.05) / (lo! + 0.05);
}

/** Composite an rgba() token over an opaque token -> the #rrggbb a user sees. A solid token covers the ground. */
function over(fg: string, bg: string): string {
  if (fg.startsWith('#')) return fg;
  const m = /rgba\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)[,\s/]+([\d.]+)\s*\)/i.exec(fg)!;
  const base = toRgb(bg);
  const a = +m[4]!;
  return (
    '#' +
    [1, 2, 3]
      .map((i) =>
        Math.round(+m[i]! * a + base[i - 1]! * (1 - a))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}

const NORMAL = 4.5;
const LARGE = 3.0;

// [label, foreground, background, threshold]
const pairs: Array<[string, string, string, number]> = [
  ['text.primary on bg.primary', colors.text.primary, colors.bg.primary, NORMAL],
  ['text.primary on bg.secondary', colors.text.primary, colors.bg.secondary, NORMAL],
  ['text.primary on bg.card', colors.text.primary, colors.bg.card, NORMAL],
  ['text.secondary on bg.primary', colors.text.secondary, colors.bg.primary, NORMAL],
  ['text.secondary on bg.card', colors.text.secondary, colors.bg.card, NORMAL],
  ['text.muted on bg.primary', colors.text.muted, colors.bg.primary, NORMAL],
  ['text.muted on bg.card', colors.text.muted, colors.bg.card, NORMAL],
  ['text.disabled on bg.primary', colors.text.disabled, colors.bg.primary, NORMAL],
  ['text.placeholder on bg.input', colors.text.placeholder, colors.bg.input, NORMAL],
  ['text.danger on bg.primary', colors.text.danger, colors.bg.primary, NORMAL],
  ['text.danger on bg.card', colors.text.danger, colors.bg.card, NORMAL],
  ['ink (onLightAccent) on aqua fill', colors.text.onLightAccent, colors.accent.aqua, NORMAL],
  ['white (onAccent) on coralStrong fill', colors.text.onAccent, colors.accent.coralStrong, NORMAL],
  // Semantic colours used as icons / large text / UI accents (3:1):
  ['aqua accent on bg.primary', colors.accent.aqua, colors.bg.primary, LARGE],
  ['coral accent on bg.primary', colors.accent.coral, colors.bg.primary, LARGE],
  ['amber accent on bg.primary', colors.accent.amber, colors.bg.primary, LARGE],
  ['green accent on bg.primary', colors.accent.green, colors.bg.primary, LARGE],
  ['status.verified on bg.primary', colors.status.verified, colors.bg.primary, LARGE],
  ['status.unverified on bg.primary', colors.status.unverified, colors.bg.primary, LARGE],
  ['status.warning on bg.primary', colors.status.warning, colors.bg.primary, LARGE],
  ['status.error on bg.primary', colors.status.error, colors.bg.primary, LARGE],
  ['priority.must on bg.card', colors.priority.must, colors.bg.card, LARGE],
  ['priority.want on bg.card', colors.priority.want, colors.bg.card, LARGE],
  ['priority.maybe on bg.card', colors.priority.maybe, colors.bg.card, LARGE],
  ['stage.purpleAccessible on bg.primary', colors.stage.purpleAccessible, colors.bg.primary, LARGE],
  ['stage.fallback on bg.primary', colors.stage.fallback, colors.bg.primary, LARGE],
  // WCAG 1.4.11: a form field's outline is the control boundary, so it needs 3:1 on the field fill and on each surface the field sits on.
  ['border.input on bg.input', colors.border.input, over(colors.bg.input, colors.bg.primary), LARGE],
  ['border.input on bg.primary', colors.border.input, colors.bg.primary, LARGE],
  ['border.input on bg.secondary', colors.border.input, colors.bg.secondary, LARGE],
  ['border.input on bg.elevated', colors.border.input, over(colors.bg.elevated, colors.bg.primary), LARGE],
  ['Daylight border.input on bg.input', colorsDaylight.border.input, colorsDaylight.bg.input, LARGE],
  ['Daylight border.input on bg.primary', colorsDaylight.border.input, colorsDaylight.bg.primary, LARGE],
  ['Daylight border.input on bg.secondary', colorsDaylight.border.input, colorsDaylight.bg.secondary, LARGE],
  // Confidence + delivery. These colour a NUMERAL (the `numeral` type role,
  // 14px / weight 500), which is NORMAL text by WCAG — large text starts at
  // 24px, or 18.66px bold — so every pair below is held to 4.5:1, not 3.0:1.
  // The three surfaces are the ones a confidence figure actually sits on: the
  // screen ground, a card row, and an elevated sheet (the darkest-composited
  // and therefore tightest of the three).
  ['confidence.live on bg.primary', colors.confidence.live, colors.bg.primary, NORMAL],
  ['confidence.live on bg.card', colors.confidence.live, colors.bg.card, NORMAL],
  ['confidence.live on bg.elevated', colors.confidence.live, colors.bg.elevated, NORMAL],
  ['confidence.aging on bg.primary', colors.confidence.aging, colors.bg.primary, NORMAL],
  ['confidence.aging on bg.card', colors.confidence.aging, colors.bg.card, NORMAL],
  ['confidence.aging on bg.elevated', colors.confidence.aging, colors.bg.elevated, NORMAL],
  ['confidence.stale on bg.primary', colors.confidence.stale, colors.bg.primary, NORMAL],
  ['confidence.stale on bg.card', colors.confidence.stale, colors.bg.card, NORMAL],
  ['confidence.stale on bg.elevated', colors.confidence.stale, colors.bg.elevated, NORMAL],
  ['confidence.dark on bg.primary', colors.confidence.dark, colors.bg.primary, NORMAL],
  ['confidence.dark on bg.card', colors.confidence.dark, colors.bg.card, NORMAL],
  ['confidence.dark on bg.elevated', colors.confidence.dark, colors.bg.elevated, NORMAL],
  ['delivery.local on bg.primary', colors.delivery.local, colors.bg.primary, NORMAL],
  ['delivery.local on bg.card', colors.delivery.local, colors.bg.card, NORMAL],
  ['delivery.local on bg.elevated', colors.delivery.local, colors.bg.elevated, NORMAL],
  ['delivery.sent on bg.primary', colors.delivery.sent, colors.bg.primary, NORMAL],
  ['delivery.sent on bg.card', colors.delivery.sent, colors.bg.card, NORMAL],
  ['delivery.sent on bg.elevated', colors.delivery.sent, colors.bg.elevated, NORMAL],
  ['delivery.failed on bg.primary', colors.delivery.failed, colors.bg.primary, NORMAL],
  ['delivery.failed on bg.card', colors.delivery.failed, colors.bg.card, NORMAL],
  ['delivery.failed on bg.elevated', colors.delivery.failed, colors.bg.elevated, NORMAL],
  // The failed bar fills with delivery.failed and draws bg.primary icons and text on it.
  ['bg.primary on delivery.failed bar', colors.bg.primary, colors.delivery.failed, LARGE],
  ['Daylight delivery.failed on bg.primary', colorsDaylight.delivery.failed, colorsDaylight.bg.primary, NORMAL],
  ['Daylight bg.primary on delivery.failed bar', colorsDaylight.bg.primary, colorsDaylight.delivery.failed, NORMAL],
  // Tokens moved out of theme.css (DP-04). Text tokens are NORMAL, marks are LARGE (3:1).
  ['tint.coralText on bg.primary', colors.tint.coralText, colors.bg.primary, NORMAL],
  ['tint.coralTextHover on bg.primary', colors.tint.coralTextHover, colors.bg.primary, NORMAL],
  ['tint.coralText on a coral/20 chip', colors.tint.coralText, over('rgba(255, 51, 102, 0.2)', colors.bg.primary), NORMAL],
  ['live.text on bg.primary', colors.live.text, colors.bg.primary, NORMAL],
  ['live.text on bg.card', colors.live.text, colors.bg.card, NORMAL],
  ['ink (onLightAccent) on live.fill', colors.text.onLightAccent, colors.live.fill, NORMAL],
  ['ink (onLightAccent) on hover.aqua fill', colors.text.onLightAccent, colors.hover.aqua, NORMAL],
  ['white (onAccent) on hover.coralStrong fill', colors.text.onAccent, colors.hover.coralStrong, NORMAL],
  ['text.disabled on bg.disabled', colors.text.disabled, over(colors.bg.disabled, colors.bg.primary), NORMAL],
  ['map.self on bg.primary', colors.map.self, colors.bg.primary, LARGE],
  ['text.primary on glass.detail', colors.text.primary, colors.glass.detail, NORMAL],
  ['text.primary on glass.panel', colors.text.primary, over(colors.glass.panel, colors.bg.primary), NORMAL],
  ['text.primary on bg.chrome', colors.text.primary, over(colors.bg.chrome, colors.bg.primary), NORMAL],
  // A chosen day, tab, view or chip, on the page and on a raised surface.
  ['text.chosen on bg.chosen over bg.primary', colors.text.chosen, over(colors.bg.chosen, colors.bg.primary), NORMAL],
  ['text.chosen on bg.chosen over bg.card', colors.text.chosen, over(colors.bg.chosen, colors.bg.card), NORMAL],
  ['Daylight text.chosen on bg.chosen', colorsDaylight.text.chosen, colorsDaylight.bg.chosen, 7],
];

// The kit draws these in both themes on the page ground and on the raised ground.
for (const [theme, p] of [['Stage', colors], ['Daylight', colorsDaylight]] as const) {
  // The filled danger and SOS button: its words need 4.5:1, and its shape and the white hold ring 3:1 (WCAG 1.4.11).
  for (const [state, red] of [['coralStrong', p.accent.coralStrong], ['hover.coralStrong', p.hover.coralStrong]] as const) {
    pairs.push([`${theme} white words on ${state}`, p.text.onAccent, red, NORMAL]);
    pairs.push([`${theme} white ring on ${state}`, '#ffffff', red, LARGE]);
    pairs.push([`${theme} ${state} shape on bg.primary`, red, p.bg.primary, LARGE]);
    pairs.push([`${theme} ${state} shape on bg.card`, red, p.bg.card, LARGE]);
  }
  // The quiet button: overlay 5 with text ink, or danger ink.
  for (const [ground, bg] of [['bg.primary', p.bg.primary], ['bg.card', p.bg.card]] as const) {
    pairs.push([`${theme} text.primary on a quiet button over ${ground}`, p.text.primary, over(p.overlay[5], bg), NORMAL]);
    pairs.push([`${theme} text.danger on a quiet button over ${ground}`, p.text.danger, over(p.overlay[5], bg), NORMAL]);
  }
  // The phone poll option: its words, voter names and percent stand on the result bar.
  const option = over(p.bg.input, p.bg.card);
  pairs.push([`${theme} text.primary on the bar of the chosen poll option`, p.text.primary, over(p.aquaAlpha[30], option), NORMAL]);
  pairs.push([`${theme} text.primary on the bar of the leading poll option`, p.text.primary, over(p.ring.aqua, option), NORMAL]);
}

describe('design token contrast (WCAG AA)', () => {
  for (const [label, fg, bg, threshold] of pairs) {
    it(`${label} clears ${threshold}:1`, () => {
      expect(contrast(fg, bg)).toBeGreaterThanOrEqual(threshold);
    });
  }

  // Locks the rationale for coralStrong: filled coral danger buttons must use the
  // deepened coralStrong (passes AA on white), never plain coral (fails). This is
  // also enforced at author-time by the web eslint no-restricted-syntax rule.
  it('coralStrong is the AA-safe danger fill; plain coral fill fails (why coralStrong exists)', () => {
    expect(contrast(colors.text.onAccent, colors.accent.coralStrong)).toBeGreaterThanOrEqual(NORMAL);
    expect(contrast('#ffffff', colors.accent.coral)).toBeLessThan(NORMAL);
  });

  // The confidence/delivery groups are ALIASES of hues that already exist and
  // are already contrast-tested above. That is the entire reason no new
  // contrast risk was introduced, so pin the aliasing itself: if someone
  // "adjusts" one of these to a bespoke hue, this fails before the ratio does.
  it('confidence + delivery are aliases of existing hues, not new colours', () => {
    expect(colors.confidence.live).toBe(colors.accent.green);
    expect(colors.confidence.aging).toBe(colors.accent.amber);
    expect(colors.confidence.stale).toBe(colors.text.muted);
    expect(colors.confidence.dark).toBe(colors.text.disabled);
    expect(colors.delivery.local).toBe(colors.text.muted);
    expect(colors.delivery.sent).toBe(colors.status.verified);
    expect(colors.delivery.failed).toBe(colors.accent.coral);
    expect(colorsDaylight.delivery.failed).toBe(colorsDaylight.accent.coral);
  });

  // Two screen-level pairs that had regressed to unreadable: the armed banner in
  // mobile app/admin/festival-map.tsx and the priority badge in
  // mobile app/crew-plan.tsx. Both are asserted in BOTH directions so the wrong
  // ink cannot come back as a "consistency" tidy-up.
  it('filled aqua takes dark ink, never white ink', () => {
    expect(contrast(colors.text.onLightAccent, colors.accent.aqua)).toBeGreaterThanOrEqual(NORMAL);
    expect(contrast(colors.text.onAccent, colors.accent.aqua)).toBeLessThan(LARGE);
  });

  // A 12% amber wash is NOT a solid amber fill. Over bg.secondary it composites
  // to a near-black, so it takes amber TEXT, not the dark ink solid amber wants.
  it('clash.mark reads as a non-text mark (3:1) on bg.primary and bg.card and aliases status.warning', () => {
    expect(contrast(colors.clash.mark, colors.bg.primary)).toBeGreaterThanOrEqual(LARGE);
    expect(contrast(colors.clash.mark, colors.bg.card)).toBeGreaterThanOrEqual(LARGE);
    expect(colors.clash.mark).toBe(colors.status.warning);
  });

  it('the amberAlpha[12] wash takes amber text, never dark ink', () => {
    const wash = over(colors.amberAlpha[12], colors.bg.secondary);
    expect(contrast(colors.accent.amber, wash)).toBeGreaterThanOrEqual(NORMAL);
    expect(contrast(colors.text.onLightAccent, wash)).toBeLessThan(LARGE);
  });
});

// Daylight (DESIGN.md "The Daylight Rule"): text and signal colours reach 7:1 on
// the grounds they sit on, because glare washes out anything less. Disabled text
// is exempt from WCAG contrast; placeholders keep the 4.5:1 floor.
describe('Daylight palette contrast', () => {
  const D = colorsDaylight;
  const SUN = 7;
  const grounds: Array<[string, string]> = [
    ['bg.primary', D.bg.primary],
    ['bg.card', D.bg.card],
  ];
  const sunText: Array<[string, string]> = [
    ['text.primary', D.text.primary],
    ['text.secondary', D.text.secondary],
    ['text.muted', D.text.muted],
    ['text.danger', D.text.danger],
    ['accent.aqua', D.accent.aqua],
    ['accent.coral', D.accent.coral],
    ['accent.amber', D.accent.amber],
    ['accent.green', D.accent.green],
    ['priority.must', D.priority.must],
    ['priority.want', D.priority.want],
    ['priority.maybe', D.priority.maybe],
    ['status.verified', D.status.verified],
    ['status.error', D.status.error],
    ['confidence.live', D.confidence.live],
    ['confidence.stale', D.confidence.stale],
    ['delivery.sent', D.delivery.sent],
    ['stage.purpleAccessible', D.stage.purpleAccessible],
  ];
  for (const [name, fg] of sunText) {
    for (const [ground, bg] of grounds) {
      it(`${name} on ${ground} >= 7:1`, () => {
        expect(contrast(fg, bg)).toBeGreaterThanOrEqual(SUN);
      });
    }
  }
  it('clash.mark reads as a non-text mark (3:1) on both grounds and aliases status.warning', () => {
    for (const [, bg] of grounds) expect(contrast(D.clash.mark, bg)).toBeGreaterThanOrEqual(LARGE);
    expect(D.clash.mark).toBe(D.status.warning);
  });
  it('placeholder text keeps 4.5:1 on inputs', () => {
    expect(contrast(D.text.placeholder, D.bg.input)).toBeGreaterThanOrEqual(NORMAL);
  });
  it('filled aqua and coral take white ink at 7:1', () => {
    expect(contrast(D.text.onAccent, D.accent.aqua)).toBeGreaterThanOrEqual(SUN);
    expect(contrast(D.text.onAccent, D.accent.coralStrong)).toBeGreaterThanOrEqual(SUN);
  });
  it('accent-fill ink (onLightAccent) reads at 7:1 on every Daylight accent fill', () => {
    for (const fill of [D.accent.aqua, D.accent.coral, D.accent.amber, D.accent.green]) {
      expect(contrast(D.text.onLightAccent, fill)).toBeGreaterThanOrEqual(SUN);
    }
  });
});

describe('DP-04 token aliases and Daylight parity', () => {
  it('status.error is the same red as text.danger on both themes', () => {
    expect(colors.status.error).toBe(colors.text.danger);
    expect(colorsDaylight.status.error).toBe(colorsDaylight.text.danger);
  });

  it('live is green per OD-3: fill and text alias accent.green on both themes', () => {
    for (const p of [colors, colorsDaylight]) {
      expect(p.live.fill).toBe(p.accent.green);
      expect(p.live.text).toBe(p.accent.green);
    }
  });

  const D = colorsDaylight;
  const SUN = 7;
  it('Daylight text and ink tokens reach 7:1 on the grounds they sit on', () => {
    for (const ground of [D.bg.primary, D.bg.card]) {
      expect(contrast(D.tint.coralText, ground)).toBeGreaterThanOrEqual(SUN);
      expect(contrast(D.tint.coralTextHover, ground)).toBeGreaterThanOrEqual(SUN);
      expect(contrast(D.live.text, ground)).toBeGreaterThanOrEqual(SUN);
      expect(contrast(D.map.self, ground)).toBeGreaterThanOrEqual(LARGE);
    }
    expect(contrast(D.text.onLightAccent, D.live.fill)).toBeGreaterThanOrEqual(SUN);
    expect(contrast(D.text.onAccent, D.hover.aqua)).toBeGreaterThanOrEqual(SUN);
    expect(contrast(D.text.onAccent, D.hover.coralStrong)).toBeGreaterThanOrEqual(SUN);
    expect(contrast(D.text.primary, D.glass.detail)).toBeGreaterThanOrEqual(SUN);
  });
});

describe('Now card ending-soon countdown', () => {
  // NowHero paints the last-ten-minutes countdown in text.danger on bg.card. Amber is brown in Daylight, so it is not used here.
  it('text.danger reads at 4.5:1 on the card in Stage and 7:1 in Daylight', () => {
    expect(contrast(colors.text.danger, over(colors.bg.card, colors.bg.primary))).toBeGreaterThanOrEqual(NORMAL);
    expect(contrast(colorsDaylight.text.danger, colorsDaylight.bg.card)).toBeGreaterThanOrEqual(7);
  });
});

describe('neutral meter', () => {
  for (const [name, p] of [['Stage', colors], ['Daylight', colorsDaylight]] as const) {
    it(`${name} control.meter reaches 3:1 on its track, on the page and on a card`, () => {
      for (const ground of [p.bg.primary, p.bg.card]) {
        expect(contrast(p.control.meter, over(p.overlay[5], over(ground, p.bg.primary)))).toBeGreaterThanOrEqual(LARGE);
      }
    });
  }
});

describe('switch off-track', () => {
  for (const [name, p] of [['Stage', colors], ['Daylight', colorsDaylight]] as const) {
    it(`${name} control.trackOff reaches 3:1 on bg.secondary and against the white thumb`, () => {
      expect(contrast(p.control.trackOff, p.bg.secondary)).toBeGreaterThanOrEqual(LARGE);
      expect(contrast(p.control.trackOff, p.text.onAccent)).toBeGreaterThanOrEqual(LARGE);
    });
  }
});

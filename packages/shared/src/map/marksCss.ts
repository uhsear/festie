// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * marksCss.ts — how marks and names look on the festival map. The page adds this sheet to its own root, so the phone
 * and the web show the same. Every class starts with `fm-` and every rule starts with `.fm`: nothing of the app leaks
 * in or out. `mapLayout.ts` counts with the same sizes, so change both together.
 */

import { MAP_AID } from '../utils/mapStyle';

/** The colours of marks and names. `marksCss.test.ts` holds their contrast. */
export const MARK_INK = {
  stage: {
    ground: '#0c0c14',
    text: '#eaeaf2',
    quietText: '#b9b9d0',
    accent: '#00e8d0',
    onAccent: '#0a0a0a',
    live: '#39ff14',
    plate: '#eaeaf2',
    onPlate: '#0a0a0a',
    sos: '#c01d3a',
    aid: MAP_AID.stage,
    noGo: '#ff9db0',
  },
  daylight: {
    ground: '#f7f7fa',
    text: '#0b0b12',
    quietText: '#2e2e44',
    accent: '#00594f',
    onAccent: '#ffffff',
    live: '#175800',
    plate: '#0b0b12',
    onPlate: '#ffffff',
    sos: '#a3001f',
    aid: MAP_AID.daylight,
    noGo: '#8c0f2c',
  },
} as const;

/** A friend with an old fix: a white face with a dashed ring, the same in both themes. */
export const OLD_FACE = { face: '#ffffff', initials: '#3a3a4e', ring: '#6c6c86' } as const;

type Ink = (typeof MARK_INK)[keyof typeof MARK_INK];
const vars = (c: Ink, soft: string) =>
  `--g:${c.ground};--t:${c.text};--t2:${c.quietText};--aq:${c.accent};--on-aq:${c.onAccent};--lv:${c.live};` +
  `--plate:${c.plate};--on-plate:${c.onPlate};--sos:${c.sos};--aid:${c.aid};--stop:${c.noGo};${soft}`;

const EASE = 'cubic-bezier(.16,1,.3,1)';

export const MARKS_CSS = `
.fm{${vars(
  MARK_INK.stage,
  '--rim:rgba(0,0,0,.6);--quiet-line:rgba(234,234,242,.42);--quiet-bg:rgba(12,12,20,.45);--name-bed:rgba(12,12,20,.86);--self-soft:rgba(0,232,208,.14);--self-line:rgba(0,232,208,.6)',
)};opacity:0;transition:opacity .12s linear}
.fm.fm-day{${vars(
  MARK_INK.daylight,
  '--rim:rgba(0,0,0,.45);--quiet-line:rgba(11,11,18,.42);--quiet-bg:rgba(247,247,250,.5);--name-bed:rgba(247,247,250,.88);--self-soft:rgba(0,89,79,.13);--self-line:rgba(0,89,79,.6)',
)}}
.fm.fm-in{opacity:1}
.fm .fm-i{width:0;height:0;font:400 16px/1.3 var(--face);letter-spacing:normal;text-transform:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent}
.fm .fm-i,.fm .fm-i *{box-sizing:border-box}
.fm .fm-i svg{display:block;max-width:none}
.fm .fm-i.fm-off{visibility:hidden}
.fm .fm-art{position:absolute;left:0;top:0;cursor:pointer;transform-origin:0 0;scale:var(--k,1);transition:scale .2s ${EASE}}
.fm .fm-hit{all:unset;position:absolute;z-index:1;cursor:pointer;border-radius:12px}
.fm .fm-hit:focus-visible{outline:3px solid var(--aq);outline-offset:4px;box-shadow:0 0 0 4px var(--g)}

.fm .fm-name{position:absolute;width:max-content;visibility:hidden;opacity:0;color:var(--t);text-align:center;cursor:pointer;text-shadow:0 0 2px var(--g),1.5px 0 0 var(--g),-1.5px 0 0 var(--g),0 1.5px 0 var(--g),0 -1.5px 0 var(--g),1.1px 1.1px 0 var(--g),-1.1px 1.1px 0 var(--g),1.1px -1.1px 0 var(--g),-1.1px -1.1px 0 var(--g)}
.fm .fm-name.fm-on{visibility:visible;opacity:1}
.fm .fm-name[data-side^=right],.fm .fm-name[data-side=r]{text-align:left}
.fm .fm-name[data-side^=left]{text-align:right}
.fm .fm-n,.fm .fm-a,.fm .fm-z{padding:0 3px;margin:0 -3px;overflow:hidden;text-overflow:ellipsis}
.fm .fm-n{max-width:calc(118px*var(--fs));font-size:calc(13px*var(--fs));font-weight:700;line-height:1.2;text-wrap:balance;overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2}
.fm .fm-a{max-width:calc(142px*var(--fs));font-size:calc(12px*var(--fs));font-weight:500;line-height:1.3;white-space:nowrap}
.fm .fm-n.fm-small{font-size:calc(12px*var(--fs));font-weight:600}
.fm .fm-z{max-width:calc(110px*var(--fs));font-size:calc(12px*var(--fs));font-weight:600;color:var(--t2)}
.fm .fm-z.fm-stop{color:var(--stop);font-weight:700}
.fm .fm-now{color:var(--lv);font-weight:700}
.fm .fm-when{color:var(--aq);font-weight:700}
.fm .fm-next{font-weight:700}
.fm .fm-age{color:var(--t2);font-weight:500;direction:ltr;unicode-bidi:isolate}
.fm .fm-zone,.fm .fm-self{pointer-events:none}

.fm .fm-stage svg{position:absolute;left:-20px;top:-14px;overflow:visible}
.fm .fm-stage .fm-halo{fill:none;stroke:var(--g);stroke-width:6;stroke-linejoin:round}
.fm .fm-hall{fill:#0b0b12}
.fm .fm-light{opacity:.55}
.fm .fm-act{fill:#fff}
.fm .fm-deck{fill:#fff;stroke:#0b0b12;stroke-width:1}
.fm .fm-truss{stroke:var(--t);stroke-width:1.6;stroke-linejoin:round}
.fm.fm-day .fm-truss{stroke:#fff}
.fm.fm-day .fm-stage .fm-halo{stroke:#0b0b12;stroke-width:4.5}
.fm .fm-around{position:absolute;left:-22px;top:-22px;width:44px;height:44px;border-radius:50%;border:3px dashed var(--t);background:var(--quiet-bg)}

.fm .fm-meet svg{position:absolute;left:-6.5px;top:-30px;overflow:visible;transform-origin:6.5px 30px}
.fm .fm-art[data-stand=flip] svg{transform:scaleX(-1)}
.fm .fm-pole{fill:none;stroke:var(--t);stroke-width:2.4;stroke-linecap:round}
.fm .fm-pole.fm-halo{stroke:var(--g);stroke-width:5.6}
.fm .fm-cloth{fill:var(--aq);stroke:var(--aq);stroke-width:.8;stroke-linejoin:round}
.fm .fm-cloth.fm-halo{fill:var(--g);stroke:var(--g);stroke-width:4}

.fm .fm-faces,.fm .fm-disc,.fm .fm-plate{position:absolute;left:var(--x,0);top:var(--y,0);transform:translate(-50%,-50%)}
.fm .fm-line{position:absolute;left:0;top:-1.25px;height:2.5px;background:#fff;transform-origin:0 50%;box-shadow:0 0 0 1px var(--rim)}
.fm .fm-foot{position:absolute;left:-3.5px;top:-3.5px;width:7px;height:7px;border-radius:50%;background:#fff;box-shadow:0 0 0 1.5px var(--rim)}
.fm.fm-day .fm-line,.fm.fm-day .fm-foot{background:#0b0b12;box-shadow:0 0 0 1px #fff}
.fm .fm-tip{position:absolute;left:-6px;top:-12px;width:12px;height:12px;background:#fff;transform:translateY(-1.5px) rotate(45deg);box-shadow:1.5px 1.5px 0 0 var(--rim);border-radius:0 0 3px 0}
.fm .fm-art[data-stand=on] .fm-line,.fm .fm-art[data-stand=on] .fm-foot,.fm .fm-art[data-stand=n] .fm-line,.fm .fm-art[data-stand=n] .fm-foot,.fm .fm-art:not([data-stand=n]) .fm-tip{display:none}

.fm .fm-faces{display:flex;width:max-content;background:#fff;border-radius:999px;padding:2px;box-shadow:0 0 0 1.5px var(--rim)}
.fm .fm-faces>span{height:calc(28px*var(--fc));min-width:calc(28px*var(--fc));border-radius:999px;display:flex;align-items:center;justify-content:center;font-size:calc(11.5px*var(--fc));font-weight:700;letter-spacing:-.01em}
.fm .fm-faces>span+span{margin-left:-4px;box-shadow:0 0 0 2px #fff}
.fm .fm-faces .fm-more{background:#0b0b12;color:#fff;padding:0 7px;font-variant-numeric:tabular-nums}
.fm .fm-faces .fm-old{background:${OLD_FACE.face};color:${OLD_FACE.initials};border:2px dashed ${OLD_FACE.ring}}

.fm .fm-plate{height:calc(24px*var(--fc));min-width:calc(24px*var(--fc));border-radius:8px;background:var(--plate);color:var(--on-plate);display:flex;align-items:center;justify-content:center;gap:2px;padding:0 calc(4.5px*var(--fc));box-shadow:0 0 0 1.5px var(--rim)}
.fm .fm-plate b{font-size:calc(12px*var(--fc));font-weight:700}
.fm .fm-plate.fm-cross{background:var(--aid);color:#fff;box-shadow:0 0 0 1.5px #fff,0 0 0 2.5px var(--rim)}
.fm .fm-plate.fm-dim{height:22px;min-width:22px;padding:0 4px;background:var(--g);color:var(--t);box-shadow:0 0 0 1px var(--quiet-line)}

.fm .fm-disc{width:46px;height:46px;border-radius:50%;background:var(--sos);border:3px solid #fff;color:#fff;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:800;box-shadow:0 0 0 1.5px var(--rim)}
.fm .fm-disc b{position:absolute;right:-9px;top:-7px;min-width:20px;height:20px;border-radius:10px;background:#fff;color:#0b0b12;font-size:12px;display:grid;place-items:center;padding:0 4px;box-shadow:0 0 0 1.5px var(--rim)}
.fm .fm-beat{position:absolute;left:var(--x,0);top:var(--y,0);width:46px;height:46px;margin:-23px 0 0 -23px;border-radius:50%;border:4px solid #ff3366;opacity:0}
.fm .fm-n.fm-solid{background:var(--sos);color:#fff;text-shadow:none;padding:3px 9px;margin:0;border-radius:8px;box-shadow:0 0 0 1.5px #fff;max-width:calc(150px*var(--fs))}

.fm .fm-you{position:absolute;left:0;top:0}
.fm .fm-dot{position:absolute;left:-10px;top:-10px;width:20px;height:20px;border-radius:50%;background:var(--aq);border:3.5px solid #fff;box-shadow:0 0 0 1.5px var(--rim)}
.fm .fm-doubt{position:absolute;left:0;top:0;transform:translate(-50%,-50%);border-radius:50%;background:var(--self-soft);border:1.5px solid var(--self-line)}
.fm .fm-nose{position:absolute;width:0;height:0}
.fm .fm-nose svg{position:absolute;left:-11px;top:-24px;overflow:visible}
.fm .fm-nose path{fill:var(--aq);stroke:#fff;stroke-width:1.6;stroke-linejoin:round;paint-order:stroke}

.fm .fm-press .fm-art{filter:brightness(1.25)}
.fm .fm-press .fm-name{text-decoration:underline;text-underline-offset:3px}
.fm .fm-sel:not(.fm-face,.fm-sos) .fm-art{scale:calc(var(--k,1)*1.2)}
.fm .fm-sel .fm-plate{box-shadow:0 0 0 2px var(--g),0 0 0 4px var(--aq)}
.fm .fm-sel .fm-plate:not(.fm-cross){background:var(--aq);color:var(--on-aq)}
.fm .fm-sel .fm-faces,.fm .fm-sel .fm-disc{box-shadow:0 0 0 3px var(--aq),0 0 0 4.5px var(--rim)}
.fm .fm-sel:not(.fm-sos) .fm-name{background:var(--aq);color:var(--on-aq);text-shadow:none;border-radius:8px;padding:3px 7px}
.fm .fm-sel:not(.fm-sos) .fm-name *{color:inherit}
.fm.fm-plan .fm-i:not(.fm-sel,.fm-sos) .fm-name{background:var(--name-bed);text-shadow:none;border-radius:6px;padding:1px 4px}

.fm .maplibregl-ctrl-bottom-left{z-index:10;left:var(--credit-x,8px);bottom:var(--credit-y,8px);transition:bottom .32s ${EASE}}
.fm.fm-nocredit .maplibregl-ctrl-bottom-left{visibility:hidden}
.fm .maplibregl-ctrl-attrib{margin:0;background:var(--g)!important;color:var(--t);font:12px/1.4 var(--face)}
.fm .maplibregl-ctrl-attrib.maplibregl-compact-show{padding:2px 24px 2px 0}
.fm .maplibregl-ctrl-attrib-inner{position:absolute;left:0;bottom:var(--credit-up,30px);box-sizing:border-box;width:max-content;max-width:var(--credit-w,300px);padding:2px 10px;border-radius:12px;background:var(--g);font-size:calc(12px*var(--credit-fs,1))}
.fm .maplibregl-ctrl-attrib a{color:var(--t);display:inline-block;line-height:24px}
.fm .maplibregl-ctrl-attrib-button::after{content:"";position:absolute;inset:-10px}
.fm .maplibregl-ctrl-attrib-button:focus:not(:focus-visible){box-shadow:none}
.fm:not(.fm-day) .maplibregl-ctrl-attrib-button{filter:invert(1)}
@media (prefers-reduced-motion:reduce){.fm,.fm .fm-art,.fm .maplibregl-ctrl-bottom-left{transition:none}.fm .fm-beat{opacity:.9;transform:scale(1.25)}}
`;

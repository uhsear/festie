import { relativeLuminance } from './contrast';

const _colorCache = new Map<string, string>();
const _initialsCache = new Map<string, string>();

export function getIdentityHash(name: string): number {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return Math.abs(hash);
}

export function getAvatarColor(name: string): string {
  if (_colorCache.has(name)) {
    const v = _colorCache.get(name)!;
    _colorCache.delete(name);
    _colorCache.set(name, v);
    return v;
  }

  const hash = getIdentityHash(name);
  // Clamp the generated hue out of the brand-accent bands so a random avatar
  // never collides with the aqua primary (~160-205deg) or the coral danger
  // accent (~335-360 / 0-20deg). Allowed span = 268deg across two arcs:
  // [21,159] (139deg) and [206,334] (129deg). Deterministic on the hash.
  const h = hash % 268;
  const hue = h < 139 ? 21 + h : 206 + (h - 139);
  const saturation = 62 + (hash % 12);
  const lightness = 46 + (hash % 10);
  const color = `hsl(${hue} ${saturation}% ${lightness}%)`;
  _colorCache.set(name, color);

  if (_colorCache.size > 200) {
    const firstKey = _colorCache.keys().next().value as string;
    if (firstKey) {
      _colorCache.delete(firstKey);
    }
  }

  return color;
}

export function getInitials(name: string): string {
  if (_initialsCache.has(name)) {
    const v = _initialsCache.get(name)!;
    _initialsCache.delete(name);
    _initialsCache.set(name, v);
    return v;
  }

  // Split by code point so an emoji's surrogate pair is never cut in half.
  // A later word that starts with an emoji or a sign gives no initial.
  const joined = name
    .split(' ')
    .filter((w, i) => i === 0 || /^[\p{L}\p{N}]/u.test(w))
    .map((w) => Array.from(w)[0])
    .join('')
    .toUpperCase();
  const result = Array.from(joined).slice(0, 2).join('');

  _initialsCache.set(name, result);

  if (_initialsCache.size > 200) {
    const firstKey = _initialsCache.keys().next().value as string;
    if (firstKey) {
      _initialsCache.delete(firstKey);
    }
  }

  return result;
}

export function normalizeIdentityName(name: string | undefined): string {
  const value = String(name || '').trim();
  return value || 'User';
}

/**
 * Guarantee WCAG AA (4.5:1) for an avatar's initials on its generated colour.
 *
 * Avatar backgrounds come from `getAvatarColor` as `hsl(H S% L%)`. Fixed white
 * text fails on the lighter hues (axe `color-contrast`). White text is the right
 * look on the dark UI, so instead of switching ink we DARKEN the background
 * (drop lightness) until white clears — a small shift only for the few bright
 * hues, none for the already-dark ones. Non-hsl input (e.g. a mocked colour)
 * passes through unchanged with white text.
 */
function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const sat = s / 100;
  const lig = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sat * Math.min(lig, 1 - lig);
  const f = (n: number) => lig - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}

const WHITE = '#ffffff';

export function avatarInk(background: string): { background: string; color: string } {
  const m = background.match(/hsl\(\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%/i);
  if (!m) return { background, color: WHITE };
  const h = parseFloat(m[1]!);
  const s = parseFloat(m[2]!);
  let l = parseFloat(m[3]!);
  const whiteClears = (L: number) => {
    const [r, g, b] = hslToRgb(h, s, L);
    return 1.05 / (relativeLuminance(r, g, b) + 0.05) >= 4.5;
  };
  // Drop lightness until white text clears AA. The floor (~L=6) is dark enough
  // that white clears for every hue, so the loop always resolves.
  while (l > 6 && !whiteClears(l)) l -= 4;
  return { background: `hsl(${Math.round(h)} ${Math.round(s)}% ${Math.round(l)}%)`, color: WHITE };
}

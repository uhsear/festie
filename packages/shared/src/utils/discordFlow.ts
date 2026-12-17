/**
 * Native Sign in with Discord: the app proves it started the flow with a verifier it keeps in memory and
 * sends only its SHA-256 (the challenge) when it starts. The server accepts the one-time code at /redeem
 * only with the matching verifier, so a code stolen from the festie:// redirect is useless.
 * No dependency: the mobile app declares no crypto module, so SHA-256 is written out here.
 */

export type DiscordIntent = 'login' | 'link' | 'reauth';
export const DISCORD_REDIRECT = 'festie://oauth/discord';
const FLOW_TTL_MS = 10 * 60 * 1000;

const K = Uint32Array.from(
  '428a2f98 71374491 b5c0fbcf e9b5dba5 3956c25b 59f111f1 923f82a4 ab1c5ed5 d807aa98 12835b01 243185be 550c7dc3 72be5d74 80deb1fe 9bdc06a7 c19bf174 e49b69c1 efbe4786 0fc19dc6 240ca1cc 2de92c6f 4a7484aa 5cb0a9dc 76f988da 983e5152 a831c66d b00327c8 bf597fc7 c6e00bf3 d5a79147 06ca6351 14292967 27b70a85 2e1b2138 4d2c6dfc 53380d13 650a7354 766a0abb 81c2c92e 92722c85 a2bfe8a1 a81a664b c24b8b70 c76c51a3 d192e819 d6990624 f40e3585 106aa070 19a4c116 1e376c08 2748774c 34b0bcb5 391c0cb3 4ed8aa4a 5b9cca4f 682e6ff3 748f82ee 78a5636f 84c87814 8cc70208 90befffa a4506ceb bef9a3f7 c67178f2'
    .split(' ')
    .map((h) => parseInt(h, 16)),
);

const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

/** SHA-256 of an ASCII string. */
export function sha256(input: string): Uint8Array {
  const len = input.length;
  const padded = new Uint8Array(Math.ceil((len + 9) / 64) * 64);
  for (let i = 0; i < len; i++) padded[i] = input.charCodeAt(i) & 0xff;
  padded[len] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor((len * 8) / 0x100000000));
  view.setUint32(padded.length - 4, (len * 8) >>> 0);
  const h = Uint32Array.of(0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19);
  const w = new Uint32Array(64);
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15]!, 7) ^ rotr(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3);
      const s1 = rotr(w[i - 2]!, 17) ^ rotr(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) | 0;
    }
    let [a, b, c, d, e, f, g, hh] = Array.from(h) as number[] as [number, number, number, number, number, number, number, number];
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i]! + w[i]!) | 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    [a, b, c, d, e, f, g, hh].forEach((v, i) => { h[i] = (h[i]! + v) | 0; });
  }
  const out = new Uint8Array(32);
  const ov = new DataView(out.buffer);
  h.forEach((v, i) => ov.setUint32(i * 4, v));
  return out;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function base64url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]!;
    if (i + 1 < bytes.length) out += B64[(n >> 6) & 63]!;
    if (i + 2 < bytes.length) out += B64[n & 63]!;
  }
  return out;
}

export type RandomBytes = (n: number) => Uint8Array;

const secureRandom: RandomBytes = (n) => {
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (!c?.getRandomValues) throw new Error('Secure random numbers are not available on this device, so Discord sign-in cannot start.');
  return c.getRandomValues(new Uint8Array(n));
};

/** 32 random bytes as 43 base64url characters, inside the 43 to 128 the server accepts. Never falls back to Math.random. */
export function createAppVerifier(random: RandomBytes = secureRandom): string {
  return base64url(random(32));
}

export function appChallenge(verifier: string): string {
  return base64url(sha256(verifier));
}

export function buildDiscordStartUrl(o: { origin: string; intent: DiscordIntent; verifier: string; ticket?: string }): string {
  const q = new URLSearchParams({ intent: o.intent, platform: 'app', app_challenge: appChallenge(o.verifier) });
  if (o.ticket) q.set('ticket', o.ticket);
  let end = o.origin.length;
  while (end > 0 && o.origin[end - 1] === '/') end--;
  return `${o.origin.slice(0, end)}/api/v1/auth/oauth/discord/start?${q.toString()}`;
}

export type DiscordRedirect = { kind: 'code'; code: string } | { kind: 'error'; error: string } | { kind: 'ignore' };

/** Reads a festie://oauth/discord link. Anything else, or a link with neither code nor error, is ignored. */
export function parseDiscordRedirect(url: string | null | undefined): DiscordRedirect {
  if (!url || url.length > 2048) return { kind: 'ignore' };
  const m = /^festie:\/\/oauth\/discord\/?(?:\?([^#]*))?(?:#.*)?$/i.exec(url);
  if (!m) return { kind: 'ignore' };
  const q = new URLSearchParams(m[1] ?? '');
  const error = q.get('error');
  if (error) return { kind: 'error', error };
  const code = q.get('code');
  return code ? { kind: 'code', code } : { kind: 'ignore' };
}

export interface DiscordFlow {
  intent: DiscordIntent;
  verifier: string;
}

/**
 * The one flow this app started, held in memory. `begin` marks it session-active while the in-app browser
 * runs; the browser's own result then `take`s it. The festie:// route may `claim` only a finished `login`
 * flow whose browser session ended without a result, so a link nobody asked for never signs the app in.
 * It may `dropEnded` a link or reauth flow in the same state, to tell the user it did not finish.
 */
export function createDiscordFlowTracker(now: () => number = Date.now) {
  let flow: (DiscordFlow & { startedAt: number; sessionActive: boolean }) | null = null;
  const live = () => (flow && now() - flow.startedAt <= FLOW_TTL_MS ? flow : null);
  return {
    begin(intent: DiscordIntent, verifier: string) {
      flow = { intent, verifier, startedAt: now(), sessionActive: true };
    },
    /** The browser session ended without delivering the redirect. */
    sessionEnded() {
      if (flow) flow.sessionActive = false;
    },
    /** Returns and clears the flow, or null when none is held or it is too old. */
    take(): DiscordFlow | null {
      const f = live();
      flow = null;
      return f && { intent: f.intent, verifier: f.verifier };
    },
    /** Clears a link or reauth flow whose browser session ended without a result, and returns its intent so the route can say it did not finish. */
    dropEnded(): DiscordIntent | null {
      const f = live();
      if (!f || f.sessionActive || f.intent === 'login') return null;
      flow = null;
      return f.intent;
    },
    claim(): DiscordFlow | null {
      const f = live();
      if (!f || f.sessionActive || f.intent !== 'login') return null;
      return this.take();
    },
  };
}

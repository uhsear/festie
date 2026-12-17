import { describe, expect, it } from 'vitest';
import {
  appChallenge,
  base64url,
  buildDiscordStartUrl,
  createAppVerifier,
  createDiscordFlowTracker,
  parseDiscordRedirect,
  sha256,
} from './discordFlow';

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

describe('sha256', () => {
  it.each([
    ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
    ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
    ['abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq', '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1'],
    ['a'.repeat(1000), '41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3'],
  ])('matches the standard vector for %j', (input, digest) => {
    expect(hex(sha256(input))).toBe(digest);
  });
});

describe('verifier and challenge', () => {
  it('matches the RFC 7636 S256 example', () => {
    expect(appChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });
  it('encodes base64url without padding', () => {
    expect(base64url(Uint8Array.of(251, 255, 254))).toBe('-__-');
    expect(base64url(Uint8Array.of(1))).toBe('AQ');
  });
  it('makes a 43 character url-safe verifier from the random source', () => {
    const v = createAppVerifier((n) => new Uint8Array(n).fill(255));
    expect(v).toHaveLength(43);
    expect(v).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
  it('refuses to invent a verifier when secure random is missing', () => {
    const real = globalThis.crypto;
    Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true });
    try {
      expect(() => createAppVerifier()).toThrow(/Secure random/);
    } finally {
      Object.defineProperty(globalThis, 'crypto', { value: real, configurable: true });
    }
  });
});

describe('buildDiscordStartUrl', () => {
  const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
  it('builds the app start url with the challenge, never the verifier', () => {
    const url = new URL(buildDiscordStartUrl({ origin: 'https://festie.us/', intent: 'login', verifier }));
    expect(url.origin + url.pathname).toBe('https://festie.us/api/v1/auth/oauth/discord/start');
    expect(url.searchParams.get('intent')).toBe('login');
    expect(url.searchParams.get('platform')).toBe('app');
    expect(url.searchParams.get('app_challenge')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
    expect(url.searchParams.has('ticket')).toBe(false);
    expect(url.href).not.toContain(verifier);
  });
  it('adds the ticket for link and reauth', () => {
    const url = new URL(buildDiscordStartUrl({ origin: 'http://localhost:4001', intent: 'link', verifier, ticket: 't k' }));
    expect(url.searchParams.get('intent')).toBe('link');
    expect(url.searchParams.get('ticket')).toBe('t k');
  });
  it('trims any number of trailing slashes from the origin in linear time', () => {
    const url = new URL(buildDiscordStartUrl({ origin: `https://festie.us${'/'.repeat(100_000)}`, intent: 'login', verifier }));
    expect(url.origin + url.pathname).toBe('https://festie.us/api/v1/auth/oauth/discord/start');
  });
});

describe('parseDiscordRedirect', () => {
  it('reads a code and an error', () => {
    expect(parseDiscordRedirect('festie://oauth/discord?code=abc_1-2')).toEqual({ kind: 'code', code: 'abc_1-2' });
    expect(parseDiscordRedirect('festie://oauth/discord?error=cancelled')).toEqual({ kind: 'error', error: 'cancelled' });
  });
  it.each([
    null,
    '',
    'festie://oauth/other?code=x',
    'festie://oauth/discord',
    'festie://oauth/discordx?code=x',
    'https://festie.us/oauth/discord?code=x',
    'festie://oauth/discord/../x?code=x',
  ])('ignores %j', (url) => {
    expect(parseDiscordRedirect(url)).toEqual({ kind: 'ignore' });
  });
});

describe('flow tracker', () => {
  const make = () => {
    let t = 0;
    const tracker = createDiscordFlowTracker(() => t);
    return { tracker, advance: (ms: number) => (t += ms) };
  };
  it('holds nothing until a flow starts, so an unsolicited code finds no verifier', () => {
    const { tracker } = make();
    expect(tracker.take()).toBeNull();
    expect(tracker.claim()).toBeNull();
  });
  it('lets the browser result take the flow once', () => {
    const { tracker } = make();
    tracker.begin('login', 'v1');
    expect(tracker.take()).toEqual({ intent: 'login', verifier: 'v1' });
    expect(tracker.take()).toBeNull();
  });
  it('does not let the route claim a flow while the browser session is running', () => {
    const { tracker } = make();
    tracker.begin('login', 'v1');
    expect(tracker.claim()).toBeNull();
    tracker.sessionEnded();
    expect(tracker.claim()).toEqual({ intent: 'login', verifier: 'v1' });
    expect(tracker.claim()).toBeNull();
  });
  it('never lets the route claim a link or reauth flow', () => {
    const { tracker } = make();
    tracker.begin('reauth', 'v1');
    tracker.sessionEnded();
    expect(tracker.claim()).toBeNull();
  });
  it('drops a flow after ten minutes', () => {
    const { tracker, advance } = make();
    tracker.begin('login', 'v1');
    tracker.sessionEnded();
    advance(10 * 60 * 1000 + 1);
    expect(tracker.claim()).toBeNull();
  });
  it('a newer flow replaces the older verifier', () => {
    const { tracker } = make();
    tracker.begin('login', 'old');
    tracker.begin('login', 'new');
    expect(tracker.take()?.verifier).toBe('new');
  });
});

describe('flow tracker dropEnded', () => {
  const make = () => createDiscordFlowTracker(() => 0);
  it('clears a finished link or reauth flow and names its intent', () => {
    for (const intent of ['link', 'reauth'] as const) {
      const tracker = make();
      tracker.begin(intent, 'v1');
      expect(tracker.dropEnded()).toBeNull();
      tracker.sessionEnded();
      expect(tracker.dropEnded()).toBe(intent);
      expect(tracker.dropEnded()).toBeNull();
    }
  });
  it('leaves a login flow for claim', () => {
    const tracker = make();
    tracker.begin('login', 'v1');
    tracker.sessionEnded();
    expect(tracker.dropEnded()).toBeNull();
    expect(tracker.claim()).toEqual({ intent: 'login', verifier: 'v1' });
  });
});

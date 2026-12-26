import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { isValidEmail, EMAIL_RE } from './email';

describe('EMAIL_RE / isValidEmail', () => {
  it('is the exact pattern of the installed zod, which the server uses', () => {
    // zod writes "\-" for the hyphen at the end of a class, where "-" means the same.
    expect(String(EMAIL_RE)).toBe(String(z.regexes.email).replaceAll('\\-]', '-]'));
  });

  it('accepts a normal address', () => {
    expect(isValidEmail('alice@example.com')).toBe(true);
    expect(EMAIL_RE.test('alice@example.com')).toBe(true);
  });

  it('accepts subdomained and plus-tagged addresses', () => {
    expect(isValidEmail('bob.smith+tag@mail.festie.us')).toBe(true);
  });

  it('rejects a missing @', () => {
    expect(isValidEmail('alice.example.com')).toBe(false);
  });

  it('rejects a missing TLD dot', () => {
    expect(isValidEmail('alice@example')).toBe(false);
  });

  it('rejects a numeric-only / too-short TLD', () => {
    expect(isValidEmail('alice@example.c')).toBe(false);
    expect(isValidEmail('alice@example.12')).toBe(false);
  });

  it('rejects addresses with whitespace', () => {
    expect(isValidEmail('alice @example.com')).toBe(false);
    expect(isValidEmail('alice@exa mple.com')).toBe(false);
  });

  it('treats empty / nullish as invalid (no throw)', () => {
    expect(isValidEmail('')).toBe(false);
    expect(isValidEmail(undefined)).toBe(false);
    expect(isValidEmail(null)).toBe(false);
  });

  it('agrees with the backend z.string().email() check', () => {
    const samples = ['a@b.com', 'a@b.co.uk', 'a@@b.com', 'a@b..com', 'a@-b.com', '.a@b.com', 'a.@b.com', 'a,b@c.com', 'a@b_c.com', 'a b@c.com', 'a@b.12', 'a@b.c-m'];
    for (const s of samples) {
      expect(isValidEmail(s), s).toBe(z.string().email().safeParse(s).success);
    }
  });
});

// Apart from invite.ts because the web app needs only this check on a first visit, not the invite page texts.
/** True when the value is shaped like a bare invite code, in either case. */
export function isValidInviteCode(code: unknown): code is string {
  // Not a check on an upper-cased copy: toUpperCase() turns some non-ASCII letters into ASCII ones.
  return typeof code === 'string' && /^[a-zA-Z0-9]{4,12}$/.test(code);
}

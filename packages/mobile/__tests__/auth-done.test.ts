// The screens before the app: one title and one filled button each, and one form for a screen that ends a task.
import { describe, it, expect } from 'vitest';
import { read } from './read-source';

const norm = (p: string) => read(p).replace(/\r\n/g, '\n');
const buttons = (src: string) => src.match(/<Button\b(?:[^<>]|=>)*\/>/g) ?? [];
const filled = (src: string) => buttons(src).filter((b) => !b.includes('variant='));
/** The part of a screen that draws the state after `from`. */
const part = (src: string, from: string, to?: string) => src.slice(src.indexOf(from), to ? src.indexOf(to, src.indexOf(from)) : undefined);

const forgot = norm('app/(auth)/forgot-password.tsx');
const reset = norm('app/reset-password.tsx');

describe('screens before the app', () => {
  it.each([
    ['sign in', norm('app/(auth)/login.tsx')],
    ['create account', norm('app/(auth)/register.tsx')],
    ['finish sign-up', norm('app/(auth)/complete-signup.tsx')],
    ['reset', part(forgot, '<KeyboardAvoidingView')],
    ['new password', part(reset, '<KeyboardAvoidingView')],
  ])('%s has one title and one filled button of 52', (_name, src) => {
    expect(src.match(/accessibilityRole="header"/g)).toHaveLength(1);
    expect(filled(src)).toHaveLength(1);
    expect(filled(src)[0]).toMatch(/size="lg"\s+fullWidth/);
  });

  it.each([
    ['link sent', part(forgot, 'if (submitted) {', '<KeyboardAvoidingView'), 'picture="done" title={AUTH_COPY.checkYourEmail}'],
    ['password changed', part(reset, 'if (done) {', 'if (expired'), 'picture="done" title={AUTH_COPY.passwordResetTitle}'],
    ['link too old', part(reset, 'if (expired || !token) {', '<KeyboardAvoidingView'), 'picture="notFound" title={deadTitle}'],
  ])('%s is a picture, words and one filled button', (_name, src, start) => {
    expect(src).toContain(`<AuthDone ${start}`);
    expect(src).not.toContain('accessibilityRole="header"');
    expect(filled(src)).toHaveLength(1);
    for (const b of buttons(src)) expect(b).toContain('size="lg"');
  });

  it('email confirmed is the same page: the done picture, the picture of a dead link, or none while it waits', () => {
    const verify = norm('app/verify-email.tsx');
    expect(verify).toContain(
      "<AuthDone picture={outcome.kind === 'done' ? 'done' : outcome.kind === 'dead' ? 'notFound' : undefined} title={title} line={body}>",
    );
    expect(verify).not.toContain('accessibilityRole="header"');
    for (const b of buttons(verify)) expect(b).toContain('size="lg"');
  });

  it('the sent screen speaks its words, because it has no live region', () => {
    expect(forgot).toContain('useAnnounce(submitted ? `${AUTH_COPY.checkYourEmail}. ${AUTH_COPY.forgotSent(sentTo)}` : null);');
  });

  it('"Use a different email" gives the focus back to the email field', () => {
    const button = buttons(forgot).find((b) => b.includes('label={AUTH_COPY.useDifferentEmail}'))!;
    expect(button).toMatch(/setSubmitted\(false\);[^]*requestAnimationFrame\(\(\) => emailRef\.current\?\.focus\(\)\);/);
  });

  it('the second button of an ending screen is quiet', () => {
    expect(buttons(part(reset, 'if (expired || !token) {', '<KeyboardAvoidingView'))[1]).toContain('variant="quiet"');
    expect(buttons(norm('app/join/[code].tsx')).find((b) => b.includes('label="Not now" size="lg"'))).toContain('variant="quiet"');
  });

  it('a dead invite is the same page, with the server words and no word of "ended" without its answer', () => {
    const join = norm('app/join/[code].tsx');
    expect(join).toContain('<AuthDone picture="notFound" title={deadTitle} line={deadLine}>');
    expect(join).toContain("inviteStatus === 'expired' ? AUTH_COPY.inviteExpiredTitle : AUTH_COPY.inviteDeadTitle");
  });

  it('the invite says who leads the crew, and never who sent the link', () => {
    for (const p of ['components/InviteCard.tsx', 'app/join/[code].tsx']) expect(norm(p)).not.toMatch(/ownerName|invites you/);
    expect(norm('components/InviteCard.tsx')).toContain('<InviteFact sign="crown" text={ownerLine} />');
  });
});

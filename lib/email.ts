// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import crypto from 'node:crypto';
import { Resend } from 'resend';
import { emailColors, emailColorsDark } from './design-css';
import { escapeHtml } from './helpers';
import { appOrigin } from './notifications/links';
import { truncate } from './notifications/payload';
import { isSafeOrganizationName } from './schemas/organization';

let _resend: any = null;

function getClient(apiKey: any) {
  if (!_resend && apiKey) _resend = new Resend(apiKey);
  return _resend;
}

// P3.4: Idempotency guard — prevents duplicate sends on retry/double-click.
// Redis-first so the guard survives a restart and is shared across processes; the
// in-memory map is the fallback when no client is passed or Redis errors.
const IDEMPOTENCY_TTL_MS = 5 * 60 * 1000; // 5 minutes
const _recentSends = new Map(); // key → timestamp

function _idempotencyKey(to: any, subject: any) {
  return `${to}:${subject}`;
}

// The recipient is PII: hash it before it becomes a Redis key.
function _redisDedupeKey(to: any, subject: any, config: any) {
  const digest = crypto.createHash('sha256').update(_idempotencyKey(to, subject)).digest('hex').slice(0, 32);
  return `${config.REDIS_PREFIX || 'fp:'}email:dedupe:${digest}`;
}

async function _checkIdempotency(to: any, subject: any, log: any, redis: any, config: any) {
  if (redis) {
    try {
      if ((await redis.exists(_redisDedupeKey(to, subject, config))) === 1) {
        log.warn('email:duplicate-suppressed', {});
        return true;
      }
      return false;
    } catch (error: any) {
      log.warn('email:dedupe-redis-failed', { error: error.message });
    }
  }
  const key = _idempotencyKey(to, subject);
  const lastSent = _recentSends.get(key);
  if (lastSent && Date.now() - lastSent < IDEMPOTENCY_TTL_MS) {
    log.warn('email:duplicate-suppressed', { lastSentMs: Date.now() - lastSent });
    return true; // duplicate
  }
  return false;
}

async function _recordSend(to: any, subject: any, log: any, redis: any, config: any) {
  if (redis) {
    try {
      await redis.set(_redisDedupeKey(to, subject, config), '1', 'PX', IDEMPOTENCY_TTL_MS);
      return;
    } catch (error: any) {
      log.warn('email:dedupe-redis-failed', { error: error.message });
    }
  }
  const key = _idempotencyKey(to, subject);
  _recentSends.set(key, Date.now());
  // Evict stale entries to prevent unbounded growth
  if (_recentSends.size > 500) {
    const now = Date.now();
    for (const [k, ts] of _recentSends) {
      if (now - ts > IDEMPOTENCY_TTL_MS) _recentSends.delete(k);
    }
  }
}

/**
 * Send a transactional email via Resend.
 * Gracefully degrades if RESEND_API_KEY is not set (logs a warning, or an error in production, and returns false).
 * Idempotent: suppresses duplicate sends to the same address+subject within 5
 * minutes, through Redis when `redis` is passed. Pass `dedupe: false` for mail that must never be silently dropped —
 * a security alert has a constant subject and a constant recipient, so the
 * guard would let an attacker suppress every alert after the first by simply
 * repeating the request. Opting out skips recording as well as checking, so an
 * exempt message neither suppresses nor is suppressed by anything else.
 */
const SUPPORT_EMAIL = 'support@festie.us';

export async function sendEmail({ to, subject, html, text, headers, idempotencyKey, config, log, _client, dedupe = true, type, redis }: any) {
  // Hard gate for non-transactional mail: no postal address or no one-click unsubscribe header, no send.
  if (MARKETING_EMAIL_TYPES.has(type) && (!_postalAddress(config) || !headers?.['List-Unsubscribe-Post'])) {
    log.debug?.('email:marketing-skip', { type, reason: 'postal address or unsubscribe link missing' });
    return false;
  }
  const apiKey = config.RESEND_API_KEY;
  if (!apiKey) {
    // A missing key in production means every user email is silently lost; surface it as an error.
    const level = config.NODE_ENV === 'production' ? 'error' : 'warn';
    log[level]('email:skip', { reason: 'RESEND_API_KEY not configured' });
    return false;
  }

  if (dedupe && (await _checkIdempotency(to, subject, log, redis, config))) return true;

  const client = _client || getClient(apiKey);
  const from = config.EMAIL_FROM || 'Festie <no-reply@festie.us>';

  try {
    // The key goes to Resend as the Idempotency-Key request header (SDK options), not as a mail header.
    // A reply to a no-reply@ address goes nowhere, so point replies on non-marketing mail at support.
    const message = {
      from,
      to: [to],
      subject,
      html,
      text,
      ...(MARKETING_EMAIL_TYPES.has(type) ? {} : { replyTo: SUPPORT_EMAIL }),
      ...(headers ? { headers } : {}),
    };
    const result = await client.emails.send(message, ...(idempotencyKey ? [{ idempotencyKey }] : []));
    if (result.error) {
      log.error('email:send-error', { error: result.error.message });
      return false;
    }
    if (dedupe) await _recordSend(to, subject, log, redis, config);
    // Only the provider id and the template name: the recipient, subject and body are PII.
    log.info('email:sent', { id: result.data?.id, type });
    return true;
  } catch (error: any) {
    log.error('email:send-failed', { error: error.message });
    return false;
  }
}

// Hosted header (public/icons/email-header-2.png, 1200x264). PNG only: email clients drop SVG. It is aqua with
// the name in dark ink and clear below its wave, so it works on both cards. Sent mails load their picture by
// address: a new picture takes a new file name, and the old files stay.
const EMAIL_HEADER_URL = 'https://festie.us/icons/email-header-2.png';

// The dark scheme. It overrides the inline light colours, so those rules need !important. A link with no
// inline colour does not, and the button is the same in both schemes.
function _darkCss() {
  const c = emailColorsDark;
  return `@media (prefers-color-scheme:dark){.fg{background:${c.ground}!important}.fc{background:${c.card}!important}.ft,.fb strong{color:${c.text}!important}.fb,.fb p{color:${c.textSecondary}!important}.fm,.fm a,.fb .fm{color:${c.textMuted}!important}.fb .fl{color:${c.link}!important}.fb a{color:${c.link}}.fr{border-top-color:${c.ground}!important}}`;
}

// A mail loads no font, so the title falls back to the nearest wide, heavy face of the reader's system.
const TITLE_FONT = "'Clash Display','Arial Black','Segoe UI',Roboto,sans-serif";

// `footer` is overridable because a security alert must not close with "you can
// safely ignore this email" directly under "change your password immediately".
function _wrapTemplate(title: any, bodyHtml: any, footer = "If you didn't request this, you can safely ignore this email.", preheaderText?: string) {
  const c = emailColors;
  const preheader = preheaderText ? escapeHtml(preheaderText) : _preheader(bodyHtml);
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>Festie: ${title}</title><style>.fb a{color:${c.link}}${_darkCss()}</style></head>
<body class="fg" bgcolor="${c.ground}" style="margin:0;padding:0;background:${c.ground};font-family:'Space Grotesk','Segoe UI',Roboto,sans-serif">
<span style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;opacity:0">${preheader}${'&zwnj;&nbsp;'.repeat(60)}</span>
<table role="presentation" class="fg" width="100%" cellpadding="0" cellspacing="0" bgcolor="${c.ground}" style="background:${c.ground};padding:16px 12px 28px">
<tr><td align="center">
<table role="presentation" class="fc" width="100%" cellpadding="0" cellspacing="0" bgcolor="${c.card}" style="max-width:480px;background:${c.card};border-radius:16px;overflow:hidden">
  <tr><td class="ft" style="padding:0;line-height:0;color:${c.text};font-size:20px;font-weight:700">
    <img class="ft" src="${EMAIL_HEADER_URL}" width="400" height="88" alt="Festie" style="display:block;border:0;border-radius:16px 16px 0 0;color:${c.text};font-size:20px;font-weight:700;width:100%;max-width:480px;height:auto">
  </td></tr>
  <tr><td style="padding:14px 24px 0;text-align:left">
    <h1 class="ft" style="margin:0;color:${c.text};font-size:28px;font-weight:700;line-height:1.15;font-family:${TITLE_FONT}">${title}</h1>
  </td></tr>
  <tr><td class="fb" style="padding:14px 24px 24px;text-align:left;color:${c.textSecondary};font-size:16px;line-height:1.6">${bodyHtml}</td></tr>
  <tr><td class="fr" style="padding:16px 24px 20px;border-top:1px solid ${c.ground}">
    <p class="fm" style="color:${c.textMuted};font-size:13px;line-height:1.5;margin:0">${footer}</p>
  </td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

/** Inbox preview text: the first paragraph that is not a greeting, as plain text. The body is already escaped HTML. */
function _preheader(bodyHtml: string): string {
  for (const m of String(bodyHtml).matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)) {
    // Split on '<' and drop each tag head instead of a tag regex, so no half-stripped markup can survive.
    const text = m[1]!.split('<').map((part, i) => (i === 0 ? part : part.slice(part.indexOf('>') + 1))).join('');
    const plain = text.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
    if (plain && !/^Hey\b/.test(plain)) return truncate(plain, 110);
  }
  return '';
}

const BODY_P = `color:${emailColors.textSecondary};font-size:16px;line-height:1.6;margin:0 0 16px`;

// The space above the pill sits in an outer cell: padding on the pill's own td would grow the pill.
// 16 + 20 + 16 makes the pill 52 high, as in the app. Its aqua stays in light mail too: see emailColors.
function _buttonHtml(url: any, label: any) {
  return `<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="padding-top:8px">
    <table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="${emailColors.accent}" style="border-radius:999px;background:${emailColors.accent}">
      <a href="${escapeHtml(url)}" style="display:inline-block;color:${emailColors.accentInk};text-decoration:none;font-size:16px;line-height:20px;font-weight:700;padding:16px 34px;border-radius:999px">${label}</a>
    </td></tr></table>
  </td></tr></table>`;
}

function _paragraphs(lines: string[]) {
  return lines.map((line) => `<p style="${BODY_P}">${escapeHtml(line)}</p>`).join('\n    ');
}

function _urlFallback(url: any) {
  return `<p class="fm" style="color:${emailColors.textMuted};font-size:13px;line-height:1.5;margin:24px 0 0">If the button doesn't work, copy and paste this URL into your browser:</p>
    <p class="fl" style="color:${emailColors.link};font-size:12px;line-height:1.5;word-break:break-all;margin:8px 0 0">${escapeHtml(url)}</p>`;
}

// The verify link lifetime is configurable, so the mail must not hard-code it.
function _minutesText(config: any) {
  const m = Math.max(1, Math.round((Number(config?.RESET_TOKEN_TTL) || 60 * 60 * 1000) / 60_000));
  return `${m} minute${m === 1 ? '' : 's'}`;
}

function _hoursText(config: any) {
  const h = Number(config?.EMAIL_VERIFY_TOKEN_TTL_HOURS) || 24;
  return `${h} hour${h === 1 ? '' : 's'}`;
}

/**
 * Send password reset email.
 */
export async function sendPasswordResetEmail({ to, username, resetUrl, config, log, _client }: any) {
  const minutes = _minutesText(config);
  const bodyHtml = `
    <p style="${BODY_P}">Your username is <strong style="color:${emailColors.text}">${escapeHtml(username)}</strong>.</p>
    <p style="${BODY_P}">We received a request to reset your password. Click the button below to choose a new one. This link expires in ${minutes}.</p>
    ${_buttonHtml(resetUrl, 'Reset password')}
    ${_urlFallback(resetUrl)}`;

  // Explicit preheader: the first paragraph holds the username, which must not show in an inbox preview.
  const html = _wrapTemplate('Reset your password', bodyHtml, undefined, `Choose a new password. This link expires in ${minutes}.`);
  const text = `Your username is ${username}.\n\nWe received a request to reset your Festie password.\n\nReset your password: ${resetUrl}\n\nThis link expires in ${minutes}.\n\nIf you didn't request this, you can safely ignore this email.`;

  return sendEmail({ to, subject: 'Reset your Festie password', html, text, config, log, _client, type: 'password_reset', dedupe: false });
}

/** Link in a verification or email-change mail. It opens the web confirm page: a GET must never consume the token, because mail scanners prefetch links. */
export function verifyEmailUrl(config: { PUBLIC_ORIGIN: string }, token: string): string {
  return `${config.PUBLIC_ORIGIN}/verify-email?token=${token}`;
}

/**
 * Send email verification email.
 */
export async function sendVerificationEmail({ to, username, verifyUrl, config, log, _client }: any) {
  const hours = _hoursText(config);
  const bodyHtml = `
    <p style="${BODY_P}">Hey <strong style="color:${emailColors.text}">${escapeHtml(username)}</strong>,</p>
    <p style="${BODY_P}">Thanks for creating your Festie account. Please verify your email address by clicking the button below. This link expires in ${hours}.</p>
    ${_buttonHtml(verifyUrl, 'Verify email')}
    ${_urlFallback(verifyUrl)}`;

  const html = _wrapTemplate('Verify your email', bodyHtml, "If you didn't create this account, you can safely ignore this email.");
  const text = `Hey ${username},\n\nThanks for creating your Festie account.\n\nVerify your email: ${verifyUrl}\n\nThis link expires in ${hours}.\n\nIf you didn't create this account, you can safely ignore this email.`;

  return sendEmail({ to, subject: 'Verify your Festie email', html, text, config, log, _client, type: 'verify_email', dedupe: false });
}

/**
 * Confirmation link sent to the proposed new address of an email change. A
 * signup verification mail ("Thanks for creating your account") reads wrong here.
 */
export async function sendEmailChangeConfirmEmail({ to, username, verifyUrl, config, log, _client }: any) {
  const hours = _hoursText(config);
  const intro = `You asked to use this address for your Festie account. Your login email changes when you confirm. This link expires in ${hours}.`;
  const bodyHtml = `
    <p style="${BODY_P}">Hey <strong style="color:${emailColors.text}">${escapeHtml(username)}</strong>,</p>
    <p style="${BODY_P}">${intro}</p>
    ${_buttonHtml(verifyUrl, 'Confirm new email')}
    ${_urlFallback(verifyUrl)}`;
  const footer = 'If you did not ask for this, ignore this email. Your account email stays the same.';
  const html = _wrapTemplate('Confirm your new email', bodyHtml, footer);
  const text = `Hey ${username},\n\n${intro}\n\nConfirm your new email: ${verifyUrl}\n\n${footer}`;
  return sendEmail({ to, subject: 'Confirm your new Festie email', html, text, config, log, _client, type: 'email_change_confirm', dedupe: false });
}

const SECURITY_FOOTER = 'Festie will never ask you for your password by email.';

/**
 * Security alert to the address on file when an email change is requested.
 * It deliberately does NOT name the proposed new address: the point is to alert
 * the account owner, not to hand an attacker who already controls the session
 * anything extra. `dedupe: false` is load-bearing — recipient and subject are
 * both constant, so the idempotency guard would deliver one alert while an
 * attacker minted links all day.
 *
 * `resetUrl` is a single-use password-reset link, passed only when the address
 * on file is verified. A reset cancels the pending change and signs out every
 * device, so "This wasn't me" is one click.
 */
export async function sendEmailChangeNoticeEmail({ to, resetUrl, config, log, _client }: any) {
  const lines = [
    'Someone requested a change to the email address on your Festie account.',
    'The change does not take effect until the new address is confirmed, so your account is still reachable at this address for now.',
    resetUrl
      ? `If this was not you, tap the button below to set a new password. That cancels the change and signs out every device. This link expires in ${_hoursText(config)}.`
      : 'If this was not you, change your password immediately. Your session may be compromised. Changing it cancels the pending change and signs every device out.',
  ];
  let bodyHtml = _paragraphs(lines);
  // The HTML line points at a button; a plain-text reader has a link instead.
  const textLines = resetUrl ? [...lines.slice(0, 2), `If this was not you, open this link to set a new password: ${resetUrl}\nThat cancels the change and signs out every device. This link expires in ${_hoursText(config)}.`] : lines;
  const text = textLines.join('\n\n');
  if (resetUrl) {
    bodyHtml += `\n    ${_buttonHtml(resetUrl, "This wasn't me")}\n    ${_urlFallback(resetUrl)}`;
  }
  const html = _wrapTemplate('Security alert', bodyHtml, SECURITY_FOOTER, 'Someone asked to change the email on your Festie account.');
  return sendEmail({
    to,
    subject: 'Security alert: Festie email change requested',
    html,
    text,
    config,
    log,
    _client,
    type: 'email_change_notice',
    dedupe: false,
  });
}

/**
 * Sent to the old address once an email change is confirmed. Like the notice,
 * it does not name the new address, and it must never be deduplicated away.
 */
export async function sendEmailChangedEmail({ to, config, log, _client }: any) {
  const lines = [
    'The email address on your Festie account was changed.',
    'Every device was signed out. Sign in with the new address from now on.',
    'If this was not you, write to support@festie.us right away.',
  ];
  const bodyHtml = _paragraphs(lines);
  const html = _wrapTemplate('Security alert', bodyHtml, SECURITY_FOOTER, 'The email on your Festie account was changed.');
  return sendEmail({
    to,
    subject: 'Your Festie email was changed',
    html,
    text: lines.join('\n\n'),
    config,
    log,
    _client,
    type: 'email_changed',
    dedupe: false,
  });
}

/** The frame the organizer emails share: paragraphs, one button to Manage and why the reader gets the mail. `footer` is plain text. */
function _sendOrganizerEmail({ to, subject, heading, lines, cta, footer, type, config, log, _client }: any) {
  const url = `${appOrigin(config)}/manage`;
  const bodyHtml = `${_paragraphs(lines)}
    ${_buttonHtml(url, cta)}`;
  const html = _wrapTemplate(heading, bodyHtml, escapeHtml(footer));
  const text = `${lines.join('\n\n')}\n\n${cta}: ${url}\n\n${footer}`;
  return sendEmail({ to, subject, html, text, config, log, _client, type, dedupe: false });
}

/**
 * The decision on an organizer's publish request, sent to the organization's owners. The text is fixed: only
 * the organization name, the festival name and the admin's note are filled in, and each is escaped.
 */
export async function sendPublishDecisionEmail({ to, organizationName, festivalName, decision, note, recipientRole = 'owner', config, log, _client }: any) {
  const approved = decision === 'approved';
  const noteText = String(note ?? '').trim().replace(/\.+$/, '');
  const lines = approved
    ? [
        `Festie reviewed ${festivalName} for ${organizationName}, and it is live.`,
        'Attendees can find it now. Open your festivals to copy the public link.',
      ]
    : [
        `Festie asked for changes to ${festivalName} before it goes live.`,
        `Note from Festie: ${noteText}${/[?!]$/.test(noteText) ? '' : '.'}`,
        'Edit your festival, then submit it again.',
      ];
  const reason = recipientRole === 'requester' ? `you asked Festie to review ${festivalName}` : `you are an owner of ${organizationName}`;
  const subjectName = String(festivalName).replace(/[\r\n]+/g, ' ');
  return _sendOrganizerEmail({
    to,
    subject: approved ? `${subjectName} is live on Festie` : `Festie asked for changes to ${subjectName}`,
    heading: approved ? 'Festival live' : 'Changes requested',
    lines,
    cta: 'Open your festivals',
    footer: `You get this email because ${reason} on Festie.`,
    type: approved ? 'publish_approved' : 'publish_declined',
    config,
    log,
    _client,
  });
}

/**
 * Tells the owners of an organization that an admin suspended it or set it active again. The text is fixed: only
 * the organization name and the admin's reason are filled in, and each is escaped. With no reason, the mail points
 * to support.
 */
export async function sendOrganizationStatusEmail({ to, organizationName, status, reason, config, log, _client }: any) {
  const suspended = status === 'suspended';
  const reasonText = String(reason ?? '').trim().replace(/\.+$/, '');
  const lines = suspended
    ? [
        `Festie paused ${organizationName}. You cannot edit its festivals until it is active again. Live festivals stay visible to attendees.`,
        reasonText ? `Reason: ${reasonText}${/[?!]$/.test(reasonText) ? '' : '.'}` : 'Contact support@festie.us.',
      ]
    : [`${organizationName} is active again on Festie. You can edit its festivals now.`];
  return _sendOrganizerEmail({
    to,
    subject: suspended ? 'Your Festie organization is paused' : 'Your Festie organization is active again',
    heading: suspended ? 'Organization paused' : 'Organization active',
    lines,
    cta: 'Open your festivals',
    footer: `You get this email because you are an owner of ${organizationName} on Festie.`,
    type: suspended ? 'organization_suspended' : 'organization_activated',
    config,
    log,
    _client,
  });
}

/**
 * Tells a person that an organization added them. The text is fixed: only the organization name and the role are
 * filled in, and the name is escaped. It carries nothing the person who added them typed (plan-v3 5.7). A name that
 * is not a plain name (a row from before the rule, or a link) is replaced by fixed words, so this mail never
 * carries a link to an address that may have no account.
 */
export async function sendOrganizationMemberEmail({ to, organizationName: storedName, role, config, log, _client }: any) {
  const organizationName = isSafeOrganizationName(String(storedName ?? '')) ? storedName : 'a team';
  const lines = [
    `You were added to ${organizationName} on Festie as ${role === 'viewer' ? 'a viewer' : `an ${role}`}.`,
    'Sign in with this email address, or create an account with it and confirm it. Then open Manage to see the festivals of your team.',
  ];
  return _sendOrganizerEmail({
    to,
    subject: `You were added to ${String(organizationName).replace(/[\r\n]+/g, ' ')} on Festie`,
    heading: 'Added to a team',
    lines,
    cta: 'Open Manage',
    footer: `You get this email because ${organizationName} added this address on Festie. If this is a mistake, ignore it.`,
    type: 'organization_member_added',
    config,
    log,
    _client,
  });
}

// ── M3 re-engagement emails ─────────────────────────────────────────────
// All of these follow the _wrapTemplate + _buttonHtml pattern and deep-link to the
// relevant surface. They degrade gracefully when RESEND_API_KEY is unset
// (sendEmail logs a warning and returns false). Origin defaults to festie.us.

// Non-transactional ("re-engagement", CAN-SPAM commercial) mail. sendEmail refuses these types unless
// EMAIL_POSTAL_ADDRESS is set and the message carries the RFC 8058 one-click unsubscribe headers.
// Transactional mail (password reset, verification, account alerts, the policy notice) is not listed.
export const MARKETING_EMAIL_TYPES = new Set(['wrap_ready', 'lineup_drop', 'days_out', 'set_times_out', 'crew_reformed']);

function _postalAddress(config: any): string {
  return typeof config?.EMAIL_POSTAL_ADDRESS === 'string' ? config.EMAIL_POSTAL_ADDRESS.trim() : '';
}

/** The key that signs unsubscribe links: EMAIL_UNSUBSCRIBE_SECRET, else SESSION_SECRET. */
export function unsubscribeSecret(config: any): string {
  return config?.EMAIL_UNSUBSCRIBE_SECRET || config?.SESSION_SECRET || '';
}

function _unsubscribeSignature(userId: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(`email-unsubscribe:${userId}`).digest('base64url');
}

/** Signed per-user unsubscribe token: `<userId>.<HMAC-SHA256>`. It never expires; an unsubscribe is safe to replay. */
export function unsubscribeToken(userId: string, secret: string): string {
  return `${userId}.${_unsubscribeSignature(userId, secret)}`;
}

/** The user id inside a valid unsubscribe token, or null for a malformed or forged one. */
export function verifyUnsubscribeToken(token: unknown, secret: string): string | null {
  if (!secret || typeof token !== 'string') return null;
  const dot = token.lastIndexOf('.');
  if (dot < 1) return null;
  const userId = token.slice(0, dot);
  const given = Buffer.from(token.slice(dot + 1));
  const expected = Buffer.from(_unsubscribeSignature(userId, secret));
  return given.length === expected.length && crypto.timingSafeEqual(given, expected) ? userId : null;
}

// Everything a marketing message needs: the unsubscribe URL, the RFC 8058 headers and the postal address.
// null (and no send) when any of them cannot be provided: no address, no signing secret or no user id.
function _marketingPrep(type: string, userId: any, config: any, log: any) {
  const address = _postalAddress(config);
  const secret = unsubscribeSecret(config);
  if (!address || !secret || !userId) {
    log?.debug?.('email:marketing-skip', { type, reason: 'postal address, signing secret or user id missing' });
    return null;
  }
  const url = `${appOrigin(config)}/api/v1/auth/unsubscribe?token=${encodeURIComponent(unsubscribeToken(String(userId), secret))}`;
  const headers = { 'List-Unsubscribe': `<${url}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' };
  return { url, address, headers };
}

// Footer + plain-text line naming the notification setting that gates this email, a one-click
// unsubscribe link and the CAN-SPAM postal address (from config because the repo is public).
function _reengagementFooter(label: string, config: any, prep: { url: string; address: string }) {
  const settings = `${appOrigin(config)}/account`;
  return {
    html: `You get this email because "${label}" is on in your Festie notification settings. <a href="${prep.url}" style="color:${emailColors.textMuted}">Turn off lineup, crew and Wrap emails and alerts</a> in one click, or change your <a href="${settings}" style="color:${emailColors.textMuted}">notification settings</a>.<br>${escapeHtml(prep.address)}`,
    text: `You get this email because "${label}" is on in your Festie notification settings. Turn off lineup, crew and Wrap emails and alerts in one click: ${prep.url}
Notification settings: ${settings}
${prep.address}`,
  };
}

// The frame all marketing emails share. leadHtml is raw markup, so the caller escapes every value
// it puts there; leadText is plain text and stays unescaped.
async function _sendMarketingEmail(
  { to, userId, username, config, log, _client, redis }: any,
  { type, label, heading, subject, leadHtml, leadText, cta, url }: Record<'type' | 'label' | 'heading' | 'subject' | 'leadHtml' | 'leadText' | 'cta' | 'url', string>,
) {
  const prep = _marketingPrep(type, userId, config, log);
  if (!prep) return false;
  const bodyHtml = `
    <p style="${BODY_P}">Hey <strong style="color:${emailColors.text}">${escapeHtml(username || 'there')}</strong>,</p>
    ${leadHtml}
    ${_buttonHtml(url, cta)}
    ${_urlFallback(url)}`;
  const footer = _reengagementFooter(label, config, prep);
  const html = _wrapTemplate(heading, bodyHtml, footer.html);
  const text = `Hey ${username || 'there'},\n\n${leadText}\n\n${cta}: ${url}\n\n${footer.text}`;
  return sendEmail({ to, subject, html, text, headers: prep.headers, config, log, _client, type, redis });
}

/**
 * "Your Wrap is ready" — deep-links to /wrap for the finished festival.
 */
export async function sendWrapReadyEmail({ festivalName, festivalId, ...recipient }: any) {
  // With no festival name the sentence cannot start with it, so the name lines are left out.
  const lead = festivalName ? `${festivalName} wrapped up. ` : '';
  const leadHtml = festivalName ? `<strong style="color:${emailColors.text}">${escapeHtml(festivalName)}</strong> wrapped up. ` : '';
  return _sendMarketingEmail(recipient, {
    type: 'wrap_ready',
    label: 'Rate your sets and Wrap',
    heading: 'Your Wrap is ready',
    subject: festivalName ? `${festivalName}: your Wrap is ready` : 'Your Wrap is ready',
    leadHtml: `<p style="${BODY_P}">${leadHtml}Your Wrap is ready: top sets, crew superlatives and your numbers.</p>`,
    leadText: `${lead}Your Wrap is ready: top sets, crew superlatives and your numbers.`,
    cta: 'Open your Wrap',
    url: `${appOrigin(recipient.config)}/wrap${festivalId ? `?festival=${encodeURIComponent(festivalId)}` : ''}`,
  });
}

/**
 * "The lineup just dropped" — deep-links to the festival page.
 */
export async function sendLineupDropEmail({ festivalName, festivalId, hasTimes = true, ...recipient }: any) {
  const name = festivalName || 'a festival you love';
  // With no timed set there is nothing to pick yet, so the mail only promises a later alert.
  const sentence = hasTimes
    ? 'is out. Start picking your sets.'
    : "is out. See who is playing. We'll tell you when set times are out.";
  return _sendMarketingEmail(recipient, {
    type: 'lineup_drop',
    label: 'New lineups and set times',
    heading: 'New lineup',
    subject: hasTimes ? `${name} lineup just dropped` : `${name} lineup is out`,
    leadHtml: `<p style="${BODY_P}">The lineup for <strong style="color:${emailColors.text}">${escapeHtml(name)}</strong> ${escapeHtml(sentence)}</p>`,
    leadText: `The lineup for ${name} ${sentence}`,
    cta: 'See the lineup',
    url: `${appOrigin(recipient.config)}/?festival=${encodeURIComponent(festivalId || '')}`,
  });
}

/**
 * "{Festival} days are out" — sent from the admin "Announce days" action, before any set has a time.
 */
export async function sendDaysOutEmail({ festivalName, festivalId, ...recipient }: any) {
  const name = festivalName || 'Your festival';
  const sentence = 'See who plays which day. Set times come later.';
  return _sendMarketingEmail(recipient, {
    type: 'days_out',
    label: 'New lineups and set times',
    heading: 'Days are out',
    subject: `${name} days are out`,
    leadHtml: `<p style="${BODY_P}">The days for <strong style="color:${emailColors.text}">${escapeHtml(name)}</strong> are out. ${sentence}</p>`,
    leadText: `The days for ${name} are out. ${sentence}`,
    cta: 'See the lineup',
    url: `${appOrigin(recipient.config)}/?festival=${encodeURIComponent(festivalId || '')}`,
  });
}

/** "Friday", "Friday and Saturday", "Fri, Sat and Sun". The set-times push and email share it. */
export function joinDayLabels(labels: string[]): string {
  if (labels.length <= 1) return labels.join('');
  return `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
}

/**
 * "{Festival} set times are out" — deep-links to the festival page. `dayLabels` names the released days
 * ("Friday and Saturday"); without them the mail says "the set times". `note` is the admin's own line.
 */
export async function sendSetTimesOutEmail({ festivalName, festivalId, dayLabels = [], note, ...recipient }: any) {
  const name = festivalName || 'Your festival';
  const days = joinDayLabels(dayLabels);
  const the = days ? `The ${days} set times` : 'The set times';
  const noteHtml = note ? `<p style="${BODY_P}">${escapeHtml(note)}</p>` : '';
  const noteText = note ? `\n\n${note}` : '';
  return _sendMarketingEmail(recipient, {
    type: 'set_times_out',
    label: 'New lineups and set times',
    heading: 'Set times are out',
    subject: days ? `${name}: ${days} set times are out` : `${name} set times are out`,
    leadHtml: `<p style="${BODY_P}">${escapeHtml(the)} for <strong style="color:${emailColors.text}">${escapeHtml(name)}</strong> are out. Pick your sets and spot clashes.</p>
    ${noteHtml}`,
    leadText: `${the} for ${name} are out. Pick your sets and spot clashes.${noteText}`,
    cta: 'See the schedule',
    url: `${appOrigin(recipient.config)}/?festival=${encodeURIComponent(festivalId || '')}`,
  });
}

/**
 * "Your crew reformed for the next one" — deep-links to the new crew.
 */
export async function sendCrewReformEmail({ crewName, festivalName, inviteUrl, ...recipient }: any) {
  const crew = crewName || 'Your crew';
  const fest = festivalName ? ` for ${festivalName}` : '';
  return _sendMarketingEmail(recipient, {
    type: 'crew_reformed',
    label: 'Crew back together',
    heading: 'Your crew is back together',
    subject: `${crew} reformed${fest}`,
    leadHtml: `<p style="${BODY_P}"><strong style="color:${emailColors.text}">${escapeHtml(crew)}</strong> is back together${escapeHtml(fest)}. Jump in.</p>`,
    leadText: `${crew} is back together${fest}. Jump in.`,
    cta: 'Join the crew',
    // Prefer an explicit invite link (the invitee may not have a festival profile
    // yet); otherwise deep-link to the crew page.
    url: inviteUrl || `${appOrigin(recipient.config)}/crew`,
  });
}

const POLICY_NOTICE_LINE = 'This is a service notice about changes to the Festie Privacy Policy and Terms. We send it to every account.';

/**
 * Policy-update notice. Transactional legal mail, so the caller sends it regardless of the
 * marketing and re-engagement opt-outs, and it carries no List-Unsubscribe header.
 * `html` is the admin's own markup; without it the body is the escaped text, one paragraph per blank line.
 * dedupe is off: the policy_notice_sends ledger is the idempotency guard, and the 5-minute
 * address+subject guard would report a suppressed send as delivered.
 */
export async function sendPolicyNoticeEmail({ to, subject, text, html, idempotencyKey, config, log, _client }: any) {
  const bodyHtml =
    html ??
    text
      .split(/\n{2,}/)
      .map((p: string) => `<p style="${BODY_P}">${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
      .join('');
  return sendEmail({
    to,
    subject,
    html: _wrapTemplate('Policy update', bodyHtml, POLICY_NOTICE_LINE),
    text: `${text}\n\n${POLICY_NOTICE_LINE}`,
    idempotencyKey,
    config,
    log,
    _client,
    dedupe: false,
    type: 'policy_notice',
  });
}

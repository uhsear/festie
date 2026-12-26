import { describe, it, expect } from 'vitest';
import { INBOX_COPY, inboxBadgeLabel, inboxFestivalName, inboxRowLabel } from './inboxCopy';

describe('inboxCopy', () => {
  it('inboxBadgeLabel caps at 9+', () => {
    expect(inboxBadgeLabel(0)).toBeNull();
    expect(inboxBadgeLabel(3)).toBe('3');
    expect(inboxBadgeLabel(10)).toBe('9+');
  });

  it('inboxRowLabel does not double the period of a body that ends in one', () => {
    expect(inboxRowLabel({ title: 'Third', body: 'Bloom.' }, '7m ago', false)).toBe('Third. Bloom. 7m ago.');
  });

  it('inboxRowLabel drops every period at the end and keeps the ones inside', () => {
    expect(inboxRowLabel({ title: 'Third...', body: ' B.o.B plays. ' }, '7m ago', false)).toBe('Third. B.o.B plays. 7m ago.');
  });

  it('inboxRowLabel adds no period after a part that ends in ? or !', () => {
    expect(inboxRowLabel({ title: 'Doors', body: 'Gates open?' }, '7m ago', false)).toBe('Doors. Gates open? 7m ago.');
    expect(inboxRowLabel({ title: 'Set change!', body: 'Moved' }, '1h ago', true)).toBe('Set change! Moved. 1h ago. Unread.');
  });

  it('inboxRowLabel names the festival and the unread state', () => {
    expect(inboxRowLabel({ title: 'Shuttle update', body: 'Runs late', festivalName: 'EDC Orlando' }, '1h ago', true)).toBe(
      'Shuttle update. Runs late. 1h ago. EDC Orlando. Unread.',
    );
  });

  it('names the festival once: not again when the title holds the whole name', () => {
    const wrap = { title: 'EDC Orlando 2026: your wrap is ready', body: 'See it', festivalName: 'EDC Orlando 2026' };
    expect(inboxFestivalName(wrap)).toBeNull();
    expect(inboxRowLabel(wrap, '45d ago', false)).toBe('EDC Orlando 2026: your wrap is ready. See it. 45d ago.');
    expect(inboxFestivalName({ ...wrap, title: 'EDC Orlando 20…' })).toBe('EDC Orlando 2026');
    expect(inboxFestivalName({ title: 'Hi' })).toBeNull();
  });

  it('does not explain our sending limits', () => {
    expect(JSON.stringify(INBOX_COPY)).not.toMatch(/alerts in an hour|quiet hours/);
  });

  it('bell label uses the real count', () => {
    expect(INBOX_COPY.bellLabelUnread(12)).toBe('Inbox, 12 unread');
  });

  it('never says "Log in"', () => {
    const all = [INBOX_COPY.title, INBOX_COPY.emptyTitle, INBOX_COPY.emptyBody, INBOX_COPY.error, INBOX_COPY.retry, INBOX_COPY.bellLabel, INBOX_COPY.unreadA11y];
    for (const s of all) expect(s).not.toMatch(/log in/i);
  });
});

export const INBOX_COPY = {
  title: 'Inbox',
  emptyTitle: 'No notifications yet',
  emptyBody: 'Set reminders, crew news, schedule changes and festival announcements show up here.',
  error: "Couldn't load your notifications.",
  retry: 'Try again',
  bellLabel: 'Inbox',
  bellLabelUnread: (n: number) => `Inbox, ${n} unread`,
  unreadA11y: 'Unread',
  urgent: 'Urgent, from Festie',
} as const;

/** The festival name for a row's second line, or null when the title already says it. */
export function inboxFestivalName(item: { title: string; festivalName?: string | null }): string | null {
  return item.festivalName && !item.title.includes(item.festivalName) ? item.festivalName : null;
}

/** Trimmed, without the periods at the end. A loop, because /\.+$/ is slow on a text with many periods. */
function bare(s: string): string {
  const text = s.trim();
  let end = text.length;
  while (text[end - 1] === '.') end -= 1;
  return text.slice(0, end);
}
const sentence = (part: string) => (/[?!]$/.test(part) ? part : `${part}.`);

/** The second line of a row: what happened, then the festival. "Urgent, from Festie" leads when it is urgent. */
export function inboxRowLine(item: { title: string; body: string; festivalName?: string | null }, urgent = false): string {
  const parts = [urgent ? INBOX_COPY.urgent : null, item.body.trim(), inboxFestivalName(item)].filter((p): p is string => !!p);
  return parts.map((part, i) => (i < parts.length - 1 ? sentence(bare(part)) : part)).join(' ');
}

/**
 * Screen-reader text for one inbox row. A title or body that already ends in a period would read as "..", so the
 * trailing periods go before the sentences are joined. A part that ends in "?" or "!" keeps it and gets no period.
 */
export function inboxRowLabel(
  item: { title: string; body: string; festivalName?: string | null },
  ago: string,
  unread: boolean,
): string {
  // Pass the row's `inboxRowLine` as the body: the text is then in the order of the row, so voice control can say what
  // it sees (WCAG 2.5.3).
  const festivalName = inboxFestivalName(item);
  const parts = [bare(item.title), bare(item.body), ago, ...(festivalName ? [bare(festivalName)] : [])];
  return `${parts.map(sentence).join(' ')}${unread ? ` ${INBOX_COPY.unreadA11y}.` : ''}`;
}

/** Bell count text: null for 0, '9+' over 9. */
export function inboxBadgeLabel(n: number): string | null {
  if (n <= 0) return null;
  return n > 9 ? '9+' : String(n);
}

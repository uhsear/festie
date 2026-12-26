import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { read } from './read-source';


describe('t47 mobile inbox wiring', () => {
  it('the inbox screen marks seen, clears the app badge and routes taps', () => {
    const src = read('app/inbox.tsx');
    expect(src).toContain('markAllSeen');
    expect(src).toContain('setBadgeCountAsync(0)');
    expect(src).toContain('routeNotification(');
  });

  it('each row names its festival and uses the shared label', () => {
    const src = read('app/inbox.tsx');
    // inboxRowLine names the festival (inboxRow.test.ts); the row shows it and both kinds of row speak it.
    expect(src).toContain('const line = inboxRowLine(item, urgent);');
    expect(src).toContain('<Text style={styles.rowBody}>{line}</Text>');
    expect(src).toContain('const label = inboxRowLabel({ title: item.title, body: line }, inboxAgo(age), unread);');
    expect(src.match(/accessibilityLabel=\{label\}/g)).toHaveLength(2);
  });

  it('rows stand under day headings, with a face or a sign first', () => {
    const src = read('app/inbox.tsx');
    expect(src).toContain('groupActivityByDay(items)');
    expect(src).toMatch(/renderSectionHeader=\{[^\n]*<SectionLabel\b/);
    expect(src).toMatch(/<InboxLead item=\{item\} urgent=\{urgent\} unread=\{unread\} \/>\s*<View style=\{styles\.rowText\}>/);
  });

  it('calls a row urgent by the announcements that still show', () => {
    const src = read('app/inbox.tsx');
    expect(src).toContain('const announcements = useAnnouncementStore((s) => s.items);');
    expect(src).toContain('const urgent = isUrgentInboxItem(item, announcements);');
    expect(src).toContain('const sign = inboxRowSign(item, urgent);');
  });

  it('puts the unread dot on the face or sign, by the marker from before this visit', () => {
    const src = read('app/inbox.tsx');
    expect(src).toContain('const unread = isInboxItemUnread(item, prevSeenAt.current);');
    expect(src).toMatch(/\{unread \? <View style=\{styles\.dot\} \/> : null\}\s*<\/View>/);
    expect(src).toMatch(/\bdot: \{[^}]*position: 'absolute',[^}]*backgroundColor: t\.colors\.accent\.aqua,/);
  });

  it('the artist line carries the same "Artist:" prefix as web', () => {
    expect(read('app/inbox.tsx')).toContain('Artist:');
    expect(read('../web/src/routes/inbox.tsx')).toContain('Artist:');
  });

  it('_layout imports routeNotification instead of defining it', () => {
    const src = read('app/_layout.tsx');
    expect(src).toContain("from '../lib/routeNotification'");
    expect(src).not.toMatch(/function routeNotification/);
  });

  it('ScreenHeader renders the bell', () => {
    expect(read('components/ScreenHeader.tsx')).toContain('<InboxBell');
  });

  it('keeps the bell at the right edge, after any header action', () => {
    expect(read('components/ScreenHeader.tsx')).toMatch(/\{right\}\s*(\{\/\*[^}]*\*\/\}\s*)?\{hideBell \? null : <InboxBell \/>\}\s*<\/View>/);
  });

  it('only the festival picker hides the bell', () => {
    expect(read('components/ScreenHeader.tsx')).toContain('{hideBell ? null : <InboxBell />}');
    const root = join(__dirname, '..');
    const passing = ['app', 'components'].flatMap((dir) =>
      readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' })
        .filter((name) => name.endsWith('.tsx'))
        .map((name) => join(dir, name).replaceAll('\\', '/'))
        .filter((path) => /<ScreenHeader\b[^>]*\bhideBell\b/.test(readFileSync(join(root, path), 'utf8'))),
    );
    expect(passing).toEqual(['components/schedule/SchedulePickerView.tsx']);
  });

  it('the bell opens /inbox and uses the shared count label', () => {
    const src = read('components/InboxBell.tsx');
    expect(src).toContain("router.push('/inbox')");
    expect(src).toContain('inboxBadgeLabel');
  });
});

describe('inbox offline and bell badge', () => {
  const src = read;
  it('shows the saved-notifications notice and puts the age at the end of the row', () => {
    const inbox = src('app/inbox.tsx');
    expect(inbox).toContain('INBOX_SAVED_NOTICE');
    expect(inbox).toContain('const ageText = <Text style={styles.rowAge}>{age}</Text>;');
    expect(inbox).toContain('{ageBelow ? null : ageText}');
    expect(inbox).toContain('accessibilityLiveRegion="polite"');
  });
  it('draws the bell count with the shared solid CountBadge', () => {
    const bell = src('components/InboxBell.tsx');
    expect(bell).toContain('<CountBadge');
    // Solid and set from the left: "9+" must not lie on the bell, nor the bell show through it.
    expect(bell).toMatch(/countBadge: \{[^}]*left: 10,[^}]*borderColor: t\.colors\.bg\.primary/);
    expect(bell).not.toContain('backgroundColor');
    const count = src('components/CountBadge.tsx');
    expect(count).toContain('backgroundColor: t.colors.accent.aqua,');
    expect(count).toContain('color: t.colors.text.onLightAccent');
    expect(src('components/CrewTabBar.tsx')).toContain('<CountBadge>');
  });
  it('moves the count off the bell at large text, where it is as tall as the bell', () => {
    const bell = src('components/InboxBell.tsx');
    expect(bell).toContain('style={[styles.countBadge, largeText && styles.countBadgeLarge]}');
    expect(bell).toMatch(/countBadgeLarge: \{\s*left: 18,/);
  });
});

import { pluralize } from './format';
import { formatUptime } from './timeAgo';

export interface AdminHealth {
  uptime: number;
  memory?: { rss: number } | null;
  connections?: number;
  onlineRooms?: number;
  database?: { totalCount: number; idleCount: number; waitingCount: number } | null;
  recent?: { minutes: number; requests: number; serverErrors: number } | null;
}

export interface DashboardStats {
  users: number;
  festivals: number;
  profiles: number;
  picks: number;
}

// Warn only when errors are both frequent (5+) and at least 2% of requests, so one stray 500 stays quiet.
const WARN_MIN_ERRORS = 5;
const WARN_ERROR_RATE = 0.02;

const pct = (n: number, d: number): string => `${d > 0 ? Math.round((n / d) * 100) : 0}%`;

interface HealthLine {
  tone: 'ok' | 'warn' | 'unknown';
  /** The short name of a health row: "Server errors are up". */
  name: string;
  /** The line under the name: "41 in 15 min, 9% of requests". Empty when there are no numbers. */
  line: string;
  /** Name and line as one sentence, for a screen that shows a single text. */
  text: string;
}

export function describeHealth(health: AdminHealth | null | undefined): HealthLine {
  const recent = health?.recent;
  if (!health || !recent) {
    return { tone: 'unknown', name: "Can't read the server numbers", line: '', text: 'Health numbers are not available.' };
  }
  const waiting = health.database?.waitingCount ?? 0;
  if (waiting > 0) {
    const name = 'The database is busy';
    const line = `${pluralize(waiting, 'request is', 'requests are')} waiting for a connection`;
    return { tone: 'warn', name, line, text: `${name}: ${line}.` };
  }
  const { serverErrors: e, requests } = recent;
  const share = `${pct(e, requests)} of requests`;
  if (e >= WARN_MIN_ERRORS && e / requests >= WARN_ERROR_RATE) {
    return {
      tone: 'warn',
      name: 'Server errors are up',
      line: `${e} in 15 min, ${share}`,
      text: `Server errors are up: ${e} in the last 15 minutes (${share}). Check the status page.`,
    };
  }
  const name = 'Festie works';
  if (e > 0) {
    const errors = pluralize(e, 'server error');
    return { tone: 'ok', name, line: `${errors} in the last 15 min, ${share}`, text: `Working. ${errors} in the last 15 minutes (${share}).` };
  }
  return { tone: 'ok', name, line: 'No server errors in the last 15 min', text: 'All good. No server errors in the last 15 minutes.' };
}

interface WaitingInput {
  /** The review queue. Null while it loads, or when the organizer platform is off. */
  queue?: { requests: readonly unknown[]; held: readonly unknown[] } | null;
  organizations?: readonly { status: string }[] | null;
  /** The open reports of the first page. `more` is true when there is a next page. */
  reports?: { count: number; more: boolean } | null;
  /** Artist review items that wait. */
  artists?: number | null;
  health?: AdminHealth | null;
}

/** What waits for an admin. `total` is the sum of the rows, and bad health is one of them. Missing numbers are not bad. */
export function waitingCounts({ queue, organizations, reports, artists, health }: WaitingInput) {
  const counts = {
    requests: queue?.requests.length ?? 0,
    organizations: (organizations ?? []).filter((o) => o.status === 'pending').length,
    held: queue?.held.length ?? 0,
    reports: reports?.count ?? 0,
    artists: artists ?? 0,
  };
  const reportsMore = !!reports?.more;
  const badHealth = describeHealth(health).tone === 'warn';
  const total = Object.values(counts).reduce((sum, n) => sum + n, badHealth ? 1 : 0);
  // With a next page of reports the count is only the least there is: "20+".
  const atLeast = (n: number) => `${n.toLocaleString()}${reportsMore ? '+' : ''}`;
  return { ...counts, reportsMore, badHealth, total, reportsText: atLeast(counts.reports), totalText: atLeast(total) };
}

export function healthDetailRows(health: AdminHealth): Array<{ label: string; value: string }> {
  const rows = [
    { label: 'Running for', value: formatUptime(health.uptime) },
    { label: 'Requests (last 15 min)', value: String(health.recent?.requests ?? 0) },
    { label: 'Server errors (last 15 min)', value: String(health.recent?.serverErrors ?? 0) },
    { label: 'Live connections', value: String(health.connections ?? 0) },
    { label: 'People online now', value: String(health.onlineRooms ?? 0) },
    { label: 'Memory in use', value: `${health.memory?.rss ?? 0} MB` },
  ];
  const db = health.database;
  if (db) {
    rows.push({
      label: 'Database connections',
      value: `${db.totalCount - db.idleCount} in use, ${db.idleCount} idle, ${db.waitingCount} waiting`,
    });
  }
  return rows;
}

export function dashboardStatRows(stats: DashboardStats): Array<{
  key: 'users' | 'festivals' | 'profiles' | 'picks';
  label: string;
  hint: string;
  value: number;
  target: 'users' | 'festivals' | 'analytics';
}> {
  return [
    { key: 'users', label: 'Users', hint: 'Accounts that are not deleted', value: stats.users, target: 'users' },
    { key: 'festivals', label: 'Festivals', hint: 'Festivals that are not deleted', value: stats.festivals, target: 'festivals' },
    { key: 'profiles', label: 'Festival plans', hint: "One person's plan for one festival", value: stats.profiles, target: 'analytics' },
    { key: 'picks', label: 'Total picks', hint: 'Sets added to plans', value: stats.picks, target: 'analytics' },
  ];
}

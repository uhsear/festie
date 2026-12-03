export interface AdminTarget {
  kind: 'festival' | 'crew' | 'user' | 'artist' | 'organization' | 'report';
  id: string;
  label: string;
  hint: string;
}

interface AdminSearchData {
  festivals: Array<{ id: string; name: string; location?: string | null }>;
  crews: Array<{ id: string; name: string; inviteCode?: string | null; festivalName?: string | null }>;
  /** Artists the caller already searched for by name (the server does the matching). */
  artists?: Array<{ id: string; name: string; label?: string | null }>;
  organizations?: Array<{ id: string; name: string; kind?: string | null; status?: string | null }>;
  /** The open member reports. */
  reports?: Array<{ id: string; reportedUsername: string; reporterUsername: string; crewName: string; setLabel?: string | null; reason: string; details: string }>;
}

const PREFIX_KINDS = { f: 'festival', u: 'user', c: 'crew', a: 'artist', o: 'organization', r: 'report' } as const;

export function searchAdminTargets(query: string, data: AdminSearchData, limit = 5): AdminTarget[] {
  let q = query.trim();
  if (!q) return [];
  let only: AdminTarget['kind'] | null = null;
  const prefix = /^([fucaor])\s+(.*)$/i.exec(q);
  if (prefix) {
    only = PREFIX_KINDS[(prefix[1] ?? '').toLowerCase() as keyof typeof PREFIX_KINDS];
    q = (prefix[2] ?? '').trim();
    if (!q) return [];
  }
  const needle = q.toLowerCase();
  const has = (s?: string | null): boolean => !!s && s.toLowerCase().includes(needle);
  const out: AdminTarget[] = [];

  if (!only || only === 'festival') {
    data.festivals
      .filter((f) => has(f.name) || has(f.location))
      .slice(0, limit)
      .forEach((f) => out.push({ kind: 'festival', id: f.id, label: f.name, hint: f.location ?? '' }));
  }
  if (!only || only === 'crew') {
    const exact = data.crews.filter((c) => c.inviteCode && c.inviteCode.toLowerCase() === needle);
    const rest = data.crews.filter((c) => !exact.includes(c) && has(c.name));
    const crews: AdminTarget[] = [
      ...exact.map((c) => ({
        kind: 'crew' as const,
        id: c.id,
        label: c.name,
        hint: `Invite code ${c.inviteCode} · ${c.festivalName ?? ''}`,
      })),
      ...rest.map((c) => ({ kind: 'crew' as const, id: c.id, label: c.name, hint: c.festivalName ?? '' })),
    ];
    out.push(...crews.slice(0, limit));
  }
  if (!only || only === 'artist') {
    (data.artists ?? [])
      .slice(0, limit)
      .forEach((a) => out.push({ kind: 'artist', id: a.id, label: a.name, hint: a.label ?? '' }));
  }
  if (!only || only === 'organization') {
    (data.organizations ?? [])
      .filter((o) => has(o.name))
      .slice(0, limit)
      .forEach((o) => out.push({ kind: 'organization', id: o.id, label: o.name, hint: [o.kind, o.status].filter(Boolean).join(' · ') }));
  }
  if (!only || only === 'report') {
    (data.reports ?? [])
      .filter((r) => has(r.reportedUsername) || has(r.reporterUsername) || has(r.crewName) || has(r.setLabel) || has(r.details))
      .slice(0, limit)
      .forEach((r) =>
        out.push({
          kind: 'report',
          id: r.id,
          label: `Report on ${r.reportedUsername || r.crewName || r.setLabel}`,
          hint: `${r.reason} · from ${r.reporterUsername}`,
        }),
      );
  }
  if (!only || only === 'user') {
    out.push({ kind: 'user', id: q, label: `Search users for "${q}"`, hint: 'Opens the user list' });
  }
  return out;
}

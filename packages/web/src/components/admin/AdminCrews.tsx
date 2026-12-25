import React, { useEffect, useRef, useState } from 'react';
import { api, mapErrorToUserMessage } from '@festie/shared/services/api';
import {
  addCrewMember,
  fetchAdminCrews,
  removeCrewMember,
  withReauth,
  type AdminCrewRow,
} from '@festie/shared/services/admin';
import { filterAdminCrews, formatDate, removeMemberCopy } from '@festie/shared/utils';
import { useToast } from '../../lib/toastContext';
import { useReauthPrompt } from '../../hooks/useReauthPrompt';
import { useShowMoreFocus } from '../../hooks/useShowMoreFocus';
import EmptyState from '../ui/EmptyState';
import LoadingState from '../ui/LoadingState';
import Button from '../ui/Button';
import ConfirmDialog from '../ui/ConfirmDialog';
import UserPickerDialog from './UserPickerDialog';
import { useAdminSearch } from './useAdminSearch';
import { PANEL_CLASS, SEARCH_INPUT_CLASS } from './adminStyles';
import { SearchX } from 'lucide-react';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';

const SEARCH_URL_DELAY_MS = 300;

interface CrewMember {
  userId: string;
  username?: string;
  role?: string;
  // Raw getMembers row fields (routes/admin-bulk.ts returns them unserialized).
  avatarKey?: string | null;
  avatarVersion?: string | null;
  joinedAt?: string;
}

function memberAvatarUrl(m: CrewMember): string | null {
  if (!m.avatarKey || !m.avatarVersion) return null;
  return `/uploads/avatars/${m.avatarKey}.webp?v=${encodeURIComponent(m.avatarVersion)}`;
}

/**
 * Crew management: list, search, delete, view members
 */
const CREW_PAGE_SIZE = 50;

export default function AdminCrews() {
  const [crews, setCrews] = useState<AdminCrewRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [{ q }, setAdminSearch] = useAdminSearch();
  // The box keeps what was typed (the URL value is trimmed); the URL follows after a pause.
  const [searchQuery, setSearchQuery] = useState(q ?? '');
  const [shown, setShown] = useState(CREW_PAGE_SIZE);
  const focusNewRows = useShowMoreFocus();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [membersByCrew, setMembersByCrew] = useState<Record<string, CrewMember[]>>({});
  const [membersLoading, setMembersLoading] = useState<Record<string, boolean>>({});
  const [membersFailed, setMembersFailed] = useState<Record<string, boolean>>({});
  const [confirmDelete, setConfirmDelete] = useState<{ id: string; title: string; description: string } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [pickerCrewId, setPickerCrewId] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<{ crewId: string; member: CrewMember } | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const { toast, toastError } = useToast();
  const { askPassword, reauthDialog } = useReauthPrompt();

  useEffect(() => {
    loadCrews();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- load once on mount

  // An outside change to q (link, finder) moves the box.
  useEffect(() => {
    setSearchQuery((t) => (t.trim() === (q ?? '') ? t : (q ?? '')));
  }, [q]);

  useEffect(() => {
    if (searchQuery.trim() === (q ?? '')) return;
    const timer = setTimeout(
      () => setAdminSearch({ tab: 'crews', ...(searchQuery.trim() && { q: searchQuery.trim() }) }, { replace: true }),
      SEARCH_URL_DELAY_MS,
    );
    return () => clearTimeout(timer);
  }, [searchQuery, q, setAdminSearch]);

  const loadCrews = async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const result = await fetchAdminCrews();
      setCrews(Array.isArray(result) ? result : []);
    } catch (err: unknown) {
      setLoadError(err);
      toastError(err, "Couldn't load crews. Try again.");
    } finally {
      setLoading(false);
    }
  };

  const loadCrewMembers = async (crewId: string, force = false) => {
    // Already cached — re-expand is instant.
    if (!force && membersByCrew[crewId]) return;
    setMembersLoading((prev) => ({ ...prev, [crewId]: true }));
    setMembersFailed((prev) => ({ ...prev, [crewId]: false }));
    try {
      const result = await api.get<CrewMember[]>(`/admin/crews/${crewId}/members`);
      setMembersByCrew((prev) => ({ ...prev, [crewId]: Array.isArray(result) ? result : [] }));
    } catch (err: unknown) {
      setMembersFailed((prev) => ({ ...prev, [crewId]: true }));
      toastError(err, "Couldn't load members. Try again.");
    } finally {
      setMembersLoading((prev) => ({ ...prev, [crewId]: false }));
    }
  };

  const handleToggleExpand = (crewId: string) => {
    if (expandedId === crewId) {
      setExpandedId(null);
      return;
    }
    setExpandedId(crewId);
    // Fire-and-forget; state drives UI.
    void loadCrewMembers(crewId);
  };

  const handleDelete = (crewId: string) => {
    const target = crews.find((c) => c.id === crewId);
    const name = target?.name || 'this crew';
    const members = target ? `${target.memberCount} member${target.memberCount === 1 ? '' : 's'}` : 'members';
    setConfirmDelete({
      id: crewId,
      title: `Delete ${name}?`,
      description: `This removes the crew and its ${members}. Members lose access to shared picks. This can't be undone.`,
    });
  };

  const doDelete = async () => {
    if (!confirmDelete) return;
    const { id } = confirmDelete;
    const name = crews.find((c) => c.id === id)?.name || 'this crew';
    setDeleteBusy(true);
    try {
      const done = await withReauth(async () => {
        await api.delete<void>(`/admin/crews/${id}`);
        return true;
      }, askPassword, { retryWrongPassword: true });
      if (done === null) return;
      const at = filteredCrews.findIndex((c) => c.id === id);
      const next = filteredCrews[at + 1] ?? filteredCrews[at - 1];
      focusPlan.current = { next: next ? `[data-crew-view="${CSS.escape(next.id)}"]` : null, fallback: 'crews-heading' };
      setCrews(crews.filter((c) => c.id !== id));
      toast(`Deleted ${name}`, 'success');
      setConfirmDelete(null);
    } catch (err: unknown) {
      toastError(err, "Couldn't delete crew. Try again.");
    } finally {
      setDeleteBusy(false);
    }
  };

  const adjustMemberCount = (crewId: string, delta: number) =>
    setCrews((prev) => prev.map((c) => (c.id === crewId ? { ...c, memberCount: c.memberCount + delta } : c)));

  const copyInviteCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      toast('Invite code copied.', 'success');
    } catch (err: unknown) {
      toastError(err, "Couldn't copy the invite code.");
    }
  };

  const pickerCrew = crews.find((c) => c.id === pickerCrewId) ?? null;

  const handlePick = async (user: { id: string; username: string }) => {
    if (!pickerCrew) return;
    await addCrewMember(pickerCrew.id, user.id);
    toast(`Added @${user.username} to ${pickerCrew.name}.`, 'success');
    adjustMemberCount(pickerCrew.id, 1);
    setPickerCrewId(null);
    void loadCrewMembers(pickerCrew.id, true);
  };

  const doRemove = async () => {
    if (!removeTarget) return;
    const { crewId, member } = removeTarget;
    const crewName = crews.find((c) => c.id === crewId)?.name || 'this crew';
    setRemoveBusy(true);
    try {
      await removeCrewMember(crewId, member.userId);
      const list = membersByCrew[crewId] ?? [];
      const at = list.findIndex((m) => m.userId === member.userId);
      const next = [list[at + 1], list[at - 1]].find((m) => m && m.role !== 'owner');
      focusPlan.current = {
        next: next ? `[data-member-remove="${CSS.escape(`${crewId}:${next.userId}`)}"]` : null,
        fallback: `crew-${crewId}-members-heading`,
      };
      setMembersByCrew((prev) => ({ ...prev, [crewId]: (prev[crewId] ?? []).filter((m) => m.userId !== member.userId) }));
      adjustMemberCount(crewId, -1);
      toast(`Removed @${member.username || member.userId} from ${crewName}.`, 'success');
      setRemoveTarget(null);
    } catch (err: unknown) {
      toastError(err, "Couldn't remove that member. Try again.");
    } finally {
      setRemoveBusy(false);
    }
  };

  const filteredCrews = filterAdminCrews(crews, searchQuery);

  // The deleted crew's or removed member's button unmounts and takes focus with it. Once the dialog has closed,
  // focus the next row's button, or the section heading when none is left. The timeout runs after the
  // dialog's own return-focus step.
  const focusPlan = useRef<{ next: string | null; fallback: string } | null>(null);
  useEffect(() => {
    const plan = focusPlan.current;
    if (!plan || removeTarget || confirmDelete) return;
    setTimeout(() => {
      if (focusPlan.current !== plan) return;
      focusPlan.current = null;
      const next = plan.next && document.querySelector<HTMLElement>(plan.next);
      (next || document.getElementById(plan.fallback))?.focus();
    }, 0);
  });
  const removeCopy = removeTarget
    ? removeMemberCopy(
        removeTarget.member.username || removeTarget.member.userId,
        crews.find((c) => c.id === removeTarget.crewId)?.name || 'this crew',
      )
    : null;

  if (loading) {
    return (
      <LoadingState label="Loading crews…" />
    );
  }

  if (loadError && crews.length === 0) {
    return (
      <EmptyState
        title="Couldn't load crews"
        description={mapErrorToUserMessage(loadError, 'Check your connection, then try again.')}
        cta={{ label: RETRY_LABEL, onClick: () => void loadCrews() }}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 id="crews-heading" tabIndex={-1} data-focus-sink className="type-label text-text-muted">Crews ({filteredCrews.length})</h2>
      </div>

      <input
        type="text"
        aria-label="Search by crew name, creator or invite code…"
        placeholder="Name, creator or invite code"
        value={searchQuery}
        onChange={(e) => {
          setSearchQuery(e.target.value);
          setShown(CREW_PAGE_SIZE);
        }}
        className={`w-full ${SEARCH_INPUT_CLASS}`}
      />

      {filteredCrews.length === 0 ? (
        <EmptyState
          icon={<SearchX className="w-9 h-9" aria-hidden="true" />}
          title={crews.length === 0 ? 'No crews yet' : 'No crews match'}
          description={crews.length === 0 ? 'Crews appear here once people create them.' : 'Try adjusting your search query.'}
        />
      ) : (
        <div className="space-y-3">
          {filteredCrews.slice(0, shown).map((crew) => {
            const isExpanded = expandedId === crew.id;
            const members = membersByCrew[crew.id];
            const isLoadingMembers = !!membersLoading[crew.id];
            const membersDidFail = !!membersFailed[crew.id] && !members;
            return (
              <div key={crew.id} className={`${PANEL_CLASS} backdrop-blur-xl p-4`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <h3 className="text-base font-semibold text-text-primary break-words">{crew.name}</h3>
                    <p className="text-xs text-text-muted mt-1 break-words">
                      {crew.memberCount} member{crew.memberCount !== 1 ? 's' : ''} ·{' '}
                      {crew.creatorUsername ? `Created by @${crew.creatorUsername}` : 'Created by a deleted user'} ·{' '}
                      {crew.festivalName ?? 'Archived festival'} · {formatDate(crew.createdAt)}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      data-crew-view={crew.id}
                      onClick={() => handleToggleExpand(crew.id)}
                      aria-expanded={isExpanded}
                      aria-label={`${isExpanded ? 'Hide' : 'View'} ${crew.name}`}
                      className="text-xs px-3 py-1.5 min-h-11 rounded-md bg-accent-aqua/20 text-accent-aqua hover:bg-accent-aqua/30 transition-colors"
                    >
                      {isExpanded ? 'Hide' : 'View'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(crew.id)}
                      aria-label={`Delete ${crew.name}`}
                      className="text-xs px-3 py-1.5 min-h-11 rounded-md bg-accent-coral/20 text-[var(--color-coral-tint-text)] hover:bg-accent-coral/30 transition-colors"
                    >
                      Delete
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="mt-3 pt-3 border-t border-glass-border space-y-3">
                    <div>
                      <p className="text-xs text-text-muted">Crew ID: {crew.id}</p>
                      {crew.inviteCode && (
                        <p className="text-xs text-text-muted flex items-center gap-2">
                          <span>Invite code {crew.inviteCode}</span>
                          <button
                            onClick={() => copyInviteCode(crew.inviteCode!)}
                            aria-label={`Copy invite code for ${crew.name}`}
                            className="inline-flex items-center min-h-11 px-3 rounded-md bg-accent-aqua/20 text-accent-aqua hover:bg-accent-aqua/30 transition-colors"
                          >
                            Copy
                          </button>
                        </p>
                      )}
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <h4 id={`crew-${crew.id}-members-heading`} tabIndex={-1} data-focus-sink className="text-sm font-semibold text-text-primary">
                          Members
                        </h4>
                        <button
                          type="button"
                          onClick={() => setPickerCrewId(crew.id)}
                          className="text-xs px-3 py-1.5 min-h-11 rounded-md bg-accent-aqua/20 text-accent-aqua hover:bg-accent-aqua/30 transition-colors"
                        >
                          Add member
                        </button>
                      </div>
                      {isLoadingMembers && !members ? (
                        <p className="text-xs text-text-muted italic">Loading members…</p>
                      ) : membersDidFail ? (
                        <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-text-danger">
                          <span>Couldn't load members.</span>
                          <button
                            type="button"
                            onClick={() => void loadCrewMembers(crew.id, true)}
                            className="inline-flex items-center min-h-11 px-3 rounded-md bg-accent-aqua/20 text-accent-aqua hover:bg-accent-aqua/30 transition-colors"
                          >
                            {RETRY_LABEL}
                          </button>
                        </div>
                      ) : !members || members.length === 0 ? (
                        <p className="text-xs text-text-muted italic">No members.</p>
                      ) : (
                        <ul className="list-none p-0 space-y-1.5">
                          {members.map((m) => (
                            <li key={m.userId} className="flex items-center gap-2 text-xs text-text-secondary">
                              {memberAvatarUrl(m) ? (
                                <img
                                  src={memberAvatarUrl(m)!}
                                  alt=""
                                  width={24}
                                  height={24}
                                  loading="lazy"
                                  decoding="async"
                                  className="w-6 h-6 shrink-0 rounded-full object-cover img-outline bg-bg-primary"
                                />
                              ) : (
                                <div
                                  className="w-6 h-6 shrink-0 rounded-full bg-bg-primary border border-glass-border flex items-center justify-center text-[length:var(--font-size-10)] text-text-muted"
                                  aria-hidden="true"
                                >
                                  {(m.username || m.userId || '?').slice(0, 1).toUpperCase()}
                                </div>
                              )}
                              <span className="min-w-0 break-all text-text-primary">{m.username || m.userId}</span>
                              {m.role !== 'owner' && <span className="shrink-0 whitespace-nowrap text-text-muted capitalize">· {m.role || 'member'}</span>}
                              {m.role === 'owner' ? (
                                <span className="ml-auto shrink-0 text-text-muted">Owner</span>
                              ) : (
                                <button
                                  data-member-remove={`${crew.id}:${m.userId}`}
                                  onClick={() => setRemoveTarget({ crewId: crew.id, member: m })}
                                  aria-label={`Remove ${m.username || m.userId} from ${crew.name}`}
                                  className="ml-auto inline-flex shrink-0 items-center min-h-11 px-3 rounded-md bg-accent-coral/20 text-[var(--color-coral-tint-text)] hover:bg-accent-coral/30 transition-colors"
                                >
                                  Remove
                                </button>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {filteredCrews.length > shown && (
            <div className="flex flex-col items-center gap-2">
              <p className="text-xs text-text-muted">
                Showing {shown} of {filteredCrews.length}
              </p>
              <Button
                type="button"
                variant="secondary"
                onClick={(e) => {
                  focusNewRows(e.currentTarget, e.currentTarget.parentElement?.previousElementSibling);
                  setShown((n) => n + CREW_PAGE_SIZE);
                }}
                className="min-h-11"
              >
                Show more
              </Button>
            </div>
          )}
        </div>
      )}
      <UserPickerDialog
        open={!!pickerCrew}
        onOpenChange={(o) => !o && setPickerCrewId(null)}
        title={`Add a member to ${pickerCrew?.name ?? ''}`}
        existingUserIds={(pickerCrew && membersByCrew[pickerCrew.id]?.map((m) => m.userId)) || []}
        fullMessage={pickerCrew && pickerCrew.memberCount >= pickerCrew.maxMembers ? `This crew is full (${pickerCrew.maxMembers} members).` : null}
        onPick={handlePick}
      />
      <ConfirmDialog
        open={!!removeTarget}
        onOpenChange={(o) => !o && setRemoveTarget(null)}
        title={removeCopy?.title || ''}
        description={removeCopy?.message}
        confirmLabel={removeCopy?.confirmLabel}
        destructive
        busy={removeBusy}
        onConfirm={doRemove}
      />
      <ConfirmDialog
        open={!!confirmDelete}
        onOpenChange={(o) => !o && setConfirmDelete(null)}
        title={confirmDelete?.title || ''}
        description={confirmDelete?.description}
        confirmLabel="Delete"
        destructive
        busy={deleteBusy}
        onConfirm={doDelete}
      />
      {reauthDialog}
    </div>
  );
}

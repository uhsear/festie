import React, { useEffect, useRef, useState } from 'react';
import Checkbox from '../ui/Checkbox';
import { useNavigate } from '@tanstack/react-router';
import { api } from '@festie/shared/services/api';
import { useAuthStore } from '@festie/shared/stores/authStore';
import { useAdminUserList } from '@festie/shared/hooks';
import {
  withReauth,
  setAdminRole,
  createResetLink,
  bulkForceLogout,
  type AdminUserRow,
} from '@festie/shared/services/admin';
import {
  formatDate,
  maskEmail,
  roleChangeCopy,
  resetLinkCopy,
  resetLinkReadyMessage,
  bulkConfirmCopy,
  summarizeBulkResults,
  toggleSelection,
  SELECTION_LIMIT_MESSAGE,
} from '@festie/shared/utils';
import { useToast } from '../../lib/toastContext';
import { useShowMoreFocus } from '../../hooks/useShowMoreFocus';
import EmptyState from '../ui/EmptyState';
import LoadingState from '../ui/LoadingState';
import ConfirmDialog from '../ui/ConfirmDialog';
import PromptDialog from '../ui/PromptDialog';
import Button from '../ui/Button';
import { SearchX } from 'lucide-react';
import { useReauthPrompt } from '../../hooks/useReauthPrompt';
import SelectionBar from './SelectionBar';
import AdminUserDetail from './AdminUserDetail';
import { useAdminSearch } from './useAdminSearch';
import { PANEL_CLASS, SEARCH_INPUT_CLASS } from './adminStyles';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';

interface ConfirmState {
  title: string;
  description?: string;
  confirmLabel: string;
  destructive?: boolean;
  run: () => Promise<void>;
}

/**
 * User management: list, search, admin toggle, deactivate
 */
export default function AdminUsers() {
  const [{ user: detailUserId }] = useAdminSearch();
  if (detailUserId) return <AdminUserDetail userId={detailUserId} />;
  return <AdminUsersList />;
}

const SEARCH_URL_DELAY_MS = 300;

// The list unmounts while a detail is open; this lets Back return focus to the opened row.
let lastOpenedUserId: string | null = null;

const cellBase =
  'flex items-center justify-between gap-3 px-2 py-1.5 before:text-sm before:font-medium before:text-text-muted before:content-[attr(data-label)] lg:table-cell lg:py-3 lg:before:content-none 2xl:px-4';

function AdminUsersList() {
  const navigate = useNavigate();
  const selfId = useAuthStore((s) => s.user?.id);
  const { users, total, hasMore, loading, loadingMore, error, search, setSearch, loadMore, refresh, patchUser, removeUser } =
    useAdminUserList();
  const rowsRef = useRef<HTMLTableSectionElement>(null);
  const focusNewRows = useShowMoreFocus();
  const [{ q }, setAdminSearch] = useAdminSearch();
  // The box keeps what was typed (the URL value is trimmed); the URL follows after a pause.
  const [text, setText] = useState(q ?? '');
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  // State lags a fast double-click; the ref blocks the second run synchronously.
  const confirmRunning = useRef(false);
  const [linkToCopy, setLinkToCopy] = useState<{ url: string; message: string; username: string } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selectionNote, setSelectionNote] = useState<string | undefined>();
  // Emails stay masked until an admin expands one row.
  // Rows from the previous term stay hidden while a different term loads; refresh and load more keep them.
  const [settledSearch, setSettledSearch] = useState(search);
  useEffect(() => {
    if (!loading) setSettledSearch(search);
  }, [loading, search]);
  const staleRows = loading && settledSearch !== search;
  const [revealedId, setRevealedId] = useState<string | null>(null);
  const { toast, toastError } = useToast();
  const { askPassword, reauthDialog } = useReauthPrompt();

  // The deleted row's button unmounts and takes focus with it. Once the dialog has closed, focus the next
  // user (or the heading). The timeout runs after the dialog's own return-focus step.
  const focusPlan = useRef<{ removedId: string; nextId: string | null } | null>(null);
  useEffect(() => {
    const plan = focusPlan.current;
    if (!plan || confirm) return;
    setTimeout(() => {
      if (focusPlan.current !== plan) return;
      focusPlan.current = null;
      if (users.some((u) => u.id === plan.removedId)) return;
      const next = plan.nextId && document.querySelector<HTMLElement>(`[data-user-open="${CSS.escape(plan.nextId)}"]`);
      (next || document.getElementById('users-heading'))?.focus();
    }, 0);
  });

  const runConfirmed = async () => {
    if (!confirm || confirmRunning.current) return;
    confirmRunning.current = true;
    setConfirmBusy(true);
    try {
      await confirm.run();
    } finally {
    // eslint-disable-next-line require-atomic-updates -- ref flag guards double-submit; the sync check above precedes any await
      confirmRunning.current = false;
      setConfirmBusy(false);
      setConfirm(null);
    }
  };

  const askToggleAdmin = (user: AdminUserRow) => {
    const grant = !user.roles.includes('admin');
    const copy = roleChangeCopy(user.username, grant);
    setConfirm({
      title: copy.title,
      description: copy.message,
      confirmLabel: copy.confirmLabel,
      destructive: !grant,
      run: async () => {
        try {
          const roles = await withReauth(async () => (await setAdminRole(user.id, grant)).roles, askPassword, { retryWrongPassword: true });
          if (!roles) return;
          patchUser(user.id, { roles });
          toast(`User ${grant ? 'granted' : 'revoked'} admin access`, 'success');
        } catch (err: unknown) {
          toastError(err, "Couldn't update user. Try again.");
        }
      },
    });
  };

  const askDelete = (user: AdminUserRow) => {
    setConfirm({
      title: `Delete ${user.username}?`,
      description: 'This permanently removes their account, picks, and crew memberships. This cannot be undone.',
      confirmLabel: 'Delete',
      destructive: true,
      run: async () => {
        try {
          const done = await withReauth(async () => {
            await api.delete<void>(`/admin/users/${user.id}`);
            return true;
          }, askPassword, { retryWrongPassword: true });
          if (!done) return;
          const at = users.findIndex((u) => u.id === user.id);
          focusPlan.current = { removedId: user.id, nextId: (users[at + 1] ?? users[at - 1])?.id ?? null };
          removeUser(user.id);
          setSelected((prev) => {
            const next = new Set(prev);
            next.delete(user.id);
            return next;
          });
          toast(`Deleted ${user.username}`, 'success');
        } catch (err: unknown) {
          toastError(err, "Couldn't delete user. Try again.");
        }
      },
    });
  };

  const askResetLink = (user: AdminUserRow) => {
    const copy = resetLinkCopy(user.username);
    setConfirm({
      title: copy.title,
      description: copy.message,
      confirmLabel: copy.confirmLabel,
      run: async () => {
        try {
          const result = await withReauth(() => createResetLink(user.id), askPassword, { retryWrongPassword: true });
          if (!result) return;
          const { resetUrl, username, expiresAt } = result;
          try {
            await navigator.clipboard.writeText(resetUrl);
            toast(`Reset link copied. ${resetLinkReadyMessage(username, expiresAt)}`, 'success');
          } catch {
            setLinkToCopy({ url: resetUrl, username, message: resetLinkReadyMessage(username, expiresAt) });
          }
        } catch (err: unknown) {
          toastError(err, "Couldn't create the reset link. Try again.");
        }
      },
    });
  };

  const askForceLogout = () => {
    const ids = [...selected];
    const copy = bulkConfirmCopy('force-logout', ids.length);
    setConfirm({
      title: copy.title,
      description: copy.message,
      confirmLabel: copy.confirmLabel,
      destructive: true,
      run: async () => {
        try {
          const done = await withReauth(() => bulkForceLogout(ids), askPassword, { retryWrongPassword: true });
          if (!done) return;
          toast(summarizeBulkResults('force-logout', done.results), 'success');
          setSelected(new Set());
          setSelectionNote(undefined);
        } catch (err: unknown) {
          toastError(err, "Couldn't sign those users out everywhere. Try again.");
        }
      },
    });
  };

  // An outside change to q (link, finder) moves the box and the list.
  useEffect(() => {
    if ((q ?? '') === search.trim()) return;
    setText(q ?? '');
    setSearch(q ?? '');
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps -- react to the URL only

  useEffect(() => {
    if (text.trim() === (q ?? '')) return;
    const timer = setTimeout(
      () => setAdminSearch({ tab: 'users', ...(text.trim() && { q: text.trim() }) }, { replace: true }),
      SEARCH_URL_DELAY_MS,
    );
    return () => clearTimeout(timer);
  }, [text, q, setAdminSearch]);

  const onToggleSelect = (id: string) => {
    const { next, limited } = toggleSelection(selected, id);
    setSelected(next);
    setSelectionNote(limited ? SELECTION_LIMIT_MESSAGE : undefined);
  };

  useEffect(() => {
    if (loading || !lastOpenedUserId) return;
    document.querySelector<HTMLElement>(`[data-user-open="${CSS.escape(lastOpenedUserId)}"]`)?.focus();
    lastOpenedUserId = null;
  }, [loading]);

  if (loading && users.length === 0 && !search) {
    return <LoadingState label="Loading users…" />;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 id="users-heading" tabIndex={-1} data-focus-sink className="type-label text-text-muted">{error && users.length === 0 ? 'Users' : `Users (${total})`}</h2>
      </div>

      <input
        type="search"
        placeholder="Search by username or email…"
        aria-label="Search users by username or email"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setSearch(e.target.value);
        }}
        className={`w-full ${SEARCH_INPUT_CLASS}`}
      />

      {loading && (users.length > 0 || !!search.trim()) && (
        <p role="status" className="text-sm text-text-muted">
          Searching…
        </p>
      )}

      {error && users.length === 0 ? (
        <div role="alert" className="text-center py-8 space-y-3">
          <p className="text-text-danger">{error}</p>
          <Button variant="secondary" size="md" onClick={refresh}>
            {RETRY_LABEL}
          </Button>
        </div>
      ) : users.length === 0 && loading ? null : staleRows ? null : users.length === 0 ? (
        <EmptyState
          icon={<SearchX className="w-9 h-9" aria-hidden="true" />}
          title="No users found"
          description={search ? `No users match "${search}". Search covers every user.` : 'No users have signed up yet.'}
        />
      ) : (
        <div
          aria-busy={loading}
          className={`${PANEL_CLASS} backdrop-blur-xl overflow-hidden transition-opacity ${loading ? 'opacity-50' : ''}`}
        >
          {/* Table on lg+, stacked label/value cards below 1024px (§6 admin). */}
          <div className="overflow-x-auto">
            <table className="w-full text-sm block lg:table">
              <caption className="sr-only">User management</caption>
              <thead className="hidden lg:table-header-group">
                <tr className="border-b border-glass-border bg-bg-primary/20">
                  <th className="px-2 py-3 2xl:px-4 text-left text-text-muted font-medium">
                    <span className="sr-only">Select</span>
                  </th>
                  <th className="px-2 py-3 2xl:px-4 text-left text-text-muted font-medium">Username</th>
                  <th className="px-2 py-3 2xl:px-4 text-left text-text-muted font-medium">Email</th>
                  <th className="px-2 py-3 2xl:px-4 text-left text-text-muted font-medium">Verified</th>
                  <th className="px-2 py-3 2xl:px-4 text-center text-text-muted font-medium">Admin</th>
                  <th className="px-2 py-3 2xl:px-4 text-left text-text-muted font-medium">Joined</th>
                  <th className="px-2 py-3 2xl:px-4 text-right text-text-muted font-medium">Actions</th>
                </tr>
              </thead>
              <tbody ref={rowsRef} className="block lg:table-row-group lg:divide-y lg:divide-glass-border">
                {users.map((user) => {
                  const isSelf = user.id === selfId;
                  const isAdminUser = user.roles.includes('admin');
                  return (
                    <tr
                      key={user.id}
                      className="block lg:table-row mb-3 rounded-xl border border-glass-border bg-bg-card/40 p-2 last:mb-0 transition-colors hover:bg-bg-primary/20 lg:mb-0 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0"
                    >
                      <td data-label="Select" className={cellBase}>
                        <Checkbox
                          label={<span className="sr-only">{`Select ${user.username}`}</span>}
                          checked={selected.has(user.id)}
                          disabled={isSelf}
                          onChange={() => onToggleSelect(user.id)}
                          className="min-w-11 justify-center"
                        />
                      </td>
                      <td data-label="Username" className={`${cellBase} font-medium text-text-primary`}>
                        <span className="flex items-center gap-2">
                          <button
                            type="button"
                            data-user-open={user.id}
                            onClick={() => {
                              lastOpenedUserId = user.id;
                              navigate({ to: '/admin', search: { tab: 'users', user: user.id, ...(q && { q }) } });
                            }}
                            className="min-h-11 text-left text-text-primary hover:text-accent-aqua focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
                          >
                            {user.username}
                          </button>
                          {isSelf && (
                            <span className="rounded-full bg-accent-aqua/20 px-2 py-0.5 text-xs text-accent-aqua">
                              You
                            </span>
                          )}
                        </span>
                      </td>
                      <td data-label="Email" className={`${cellBase} text-xs text-text-secondary lg:text-xs`}>
                        <span className="flex min-w-0 flex-1 items-center gap-2">
                          <span
                            data-testid={`user-email-${user.id}`}
                            className={`min-w-0 break-all ${revealedId === user.id ? '' : 'xl:whitespace-nowrap'}`}
                          >
                            {user.email !== null && revealedId === user.id ? user.email : maskEmail(user.email)}
                          </span>
                          {user.email !== null && (
                            <button
                              type="button"
                              onClick={() => setRevealedId(revealedId === user.id ? null : user.id)}
                              aria-pressed={revealedId === user.id}
                              aria-label={`${revealedId === user.id ? 'Hide' : 'Show'} full email for ${user.username}`}
                              className="px-2 min-h-11 rounded-md text-xs text-accent-aqua hover:bg-accent-aqua/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
                            >
                              {revealedId === user.id ? 'Hide' : 'Show'}
                            </button>
                          )}
                        </span>
                      </td>
                      <td data-label="Verified" className={`${cellBase} xl:whitespace-nowrap`}>
                        {user.emailVerified ? (
                          <span className="inline-flex items-center gap-1.5 text-sm text-accent-green">
                            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-accent-green" />
                            Verified
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-sm text-text-muted">
                            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-text-muted" />
                            Not verified
                          </span>
                        )}
                      </td>
                      <td data-label="Admin" className={`${cellBase} lg:text-center`}>
                        {isAdminUser ? (
                          <span className="text-xs font-bold text-accent-aqua">ADMIN</span>
                        ) : (
                          <span className="text-xs text-text-muted lg:hidden">—</span>
                        )}
                      </td>
                      <td data-label="Joined" className={`${cellBase} text-xs text-text-muted xl:whitespace-nowrap`}>
                        {formatDate(user.createdAt)}
                      </td>
                      <td data-label="Actions" className={`${cellBase} lg:text-right xl:whitespace-nowrap`}>
                        <span className="flex flex-wrap gap-2 lg:justify-end xl:flex-nowrap">
                          <button
                            type="button"
                            aria-label={`Copy reset link for ${user.username}`}
                            onClick={() => askResetLink(user)}
                            className="text-xs px-2 py-1 min-h-11 rounded-md bg-bg-primary/40 text-text-secondary hover:bg-bg-primary/60 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
                          >
                            Copy reset link
                          </button>
                          {!isSelf && (
                            <>
                              <button
                                type="button"
                                aria-label={`${isAdminUser ? 'Revoke admin from' : 'Grant admin to'} ${user.username}`}
                                onClick={() => askToggleAdmin(user)}
                                className="text-xs px-2 py-1 min-h-11 rounded-md bg-accent-aqua/20 text-accent-aqua hover:bg-accent-aqua/30 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
                              >
                                {isAdminUser ? 'Revoke' : 'Grant'} admin
                              </button>
                              <button
                                type="button"
                                aria-label={`Delete ${user.username}`}
                                onClick={() => askDelete(user)}
                                className="text-xs px-2 py-1 min-h-11 rounded-md bg-accent-coral/20 text-[var(--color-coral-tint-text)] hover:bg-accent-coral/30 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
                              >
                                Delete
                              </button>
                            </>
                          )}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {users.length > 0 && !staleRows && (
        <div className="flex flex-col items-center gap-2">
          <p className="text-xs text-text-muted">
            Showing {users.length} of {total}
          </p>
          {error && (
            <div role="alert" className="flex flex-wrap items-center justify-center gap-2 text-sm text-text-danger">
              <span>{error}</span>
              <Button type="button" variant="secondary" size="md" onClick={() => loadMore()}>
                {RETRY_LABEL}
              </Button>
            </div>
          )}
          {hasMore && (
            <Button
              type="button"
              variant="secondary"
              isLoading={loadingMore}
              onClick={(e) => {
                focusNewRows(e.currentTarget, rowsRef.current?.lastElementChild);
                void loadMore();
              }}
              className="min-h-11"
            >
              Load more
            </Button>
          )}
        </div>
      )}

      <SelectionBar
        count={selected.size}
        actionLabel="Sign out everywhere"
        onAction={askForceLogout}
        onClear={() => {
          setSelected(new Set());
          setSelectionNote(undefined);
        }}
        note={selectionNote}
      />

      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={confirm?.title || ''}
        description={confirm?.description}
        confirmLabel={confirm?.confirmLabel}
        destructive={confirm?.destructive}
        busy={confirmBusy}
        onConfirm={runConfirmed}
      />
      <PromptDialog
        open={linkToCopy !== null}
        onOpenChange={(o) => !o && setLinkToCopy(null)}
        title={`Reset link for ${linkToCopy?.username ?? 'user'}`}
        description={`Copy it by hand. ${linkToCopy?.message ?? ''}`}
        defaultValue={linkToCopy?.url ?? ''}
        confirmLabel="Done"
        onConfirm={() => setLinkToCopy(null)}
        maxLength={500}
      />
      {reauthDialog}
    </div>
  );
}

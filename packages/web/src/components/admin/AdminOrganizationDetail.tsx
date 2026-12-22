import React, { useEffect, useRef, useState } from 'react';
import Button from '../ui/Button';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, SearchX } from 'lucide-react';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { pluralize } from '@festie/shared/utils/format';
import { orgStatusLabel } from '@festie/shared/utils/admin';
import {
  addOrganizationMember,
  handBackFestival,
  removeOrganizationMember,
  removePendingMember,
  setOrganizationStatus,
  setOrganizationVerified,
  transferFestival,
} from '@festie/shared/services/adminOrganizations';
import { organizerFestivalStatus, updateManageOrganization, type OrgRole } from '@festie/shared/services/organizer';
import { useToast } from '../../lib/toastContext';
import EmptyState from '../ui/EmptyState';
import LoadingState from '../ui/LoadingState';
import ConfirmDialog from '../ui/ConfirmDialog';
import PromptDialog from '../ui/PromptDialog';
import { INPUT_CLASS } from './adminStyles';
import { adminKeys, useAdminFestivals, useOrganization } from './adminQueries';
import { useAdminSearch } from './useAdminSearch';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';

interface Props {
  organizationId: string;
  onBack: () => void;
  /** Runs a member change that needs a recent password, asking for it when the server wants it. */
  reauth: <T>(run: () => Promise<T>) => Promise<T | null>;
}

type Pending = { focus?: { next: string | null; fallback: string }; title: string; description: string; label: string; successMessage: string; destructive?: boolean; run: () => Promise<unknown> } | null;

const ROLES: ReadonlyArray<{ value: OrgRole; label: string }> = [
  { value: 'owner', label: 'Owner' },
  { value: 'editor', label: 'Editor' },
  { value: 'viewer', label: 'Viewer' },
];

const smallButton =
  'inline-flex items-center justify-center min-h-11 px-3 rounded-xl border border-glass-border text-sm text-text-primary hover:bg-bg-card transition-colors disabled:opacity-50';

/** One organization: status, verification, members by email, pending members and its festivals. */
export default function AdminOrganizationDetail({ organizationId, onBack, reauth }: Props) {
  const queryClient = useQueryClient();
  const { toast, toastError } = useToast();
  const [, setAdminSearch] = useAdminSearch();
  const org = useOrganization(organizationId);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const loaded = Boolean(org.data);
  // The list view that held focus is gone; land on the heading once the detail renders.
  useEffect(() => {
    if (loaded) headingRef.current?.focus();
  }, [loaded, organizationId]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<OrgRole>('owner');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Pending>(null);
  const [suspending, setSuspending] = useState(false);
  const [moveId, setMoveId] = useState('');
  const [newName, setNewName] = useState('');
  const festivals = useAdminFestivals();

  // The removed row's button unmounts and takes focus with it. Once the dialog has closed, focus the next
  // row's button, or the section heading when none is left. The timeout runs after the dialog's own return-focus step.
  const focusPlan = useRef<{ next: string | null; fallback: string } | null>(null);
  useEffect(() => {
    const plan = focusPlan.current;
    if (!plan || pending || busy) return;
    setTimeout(() => {
      if (focusPlan.current !== plan) return;
      focusPlan.current = null;
      const next = plan.next && document.querySelector<HTMLElement>(plan.next);
      (next || document.getElementById(plan.fallback))?.focus();
    }, 0);
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: adminKeys.organization(organizationId) });
    await queryClient.invalidateQueries({ queryKey: adminKeys.organizations });
  };

  const act = async (run: () => Promise<unknown>, done: string, fail: string) => {
    setBusy(true);
    try {
      const result = await run();
      if (result === null) return;
      toast(done, 'success');
      await refresh();
    } catch (err) {
      toastError(err, fail);
    } finally {
      setBusy(false);
    }
  };

  const addMember = async (event: React.FormEvent) => {
    event.preventDefault();
    const address = email.trim().toLowerCase();
    await act(
      async () => {
        const added = await reauth(() => addOrganizationMember(organizationId, { email: address, role }));
        if (added !== null) setEmail('');
        return added;
      },
      'Member added. A person without an account joins when they sign in with this email and confirm it.',
      "Couldn't add the member. Try again.",
    );
  };

  // The rename goes through the organizer PUT, which lets an admin change a verified name that an owner cannot.
  const rename = async (event: React.FormEvent) => {
    event.preventDefault();
    const name = newName.trim();
    await act(
      async () => {
        const renamed = await updateManageOrganization(organizationId, { name });
        setNewName('');
        return renamed;
      },
      'Organization renamed.',
      "Couldn't rename it. Try again.",
    );
  };

  const confirm = async () => {
    if (!pending) return;
    const { run, successMessage, focus } = pending;
    focusPlan.current = focus ?? null;
    // The dialog stays open with its busy label until the request and the refetch end.
    try {
      await act(run, successMessage, "Couldn't finish that. Try again.");
    } finally {
      setPending(null);
    }
  };

  const back = (
    <button type="button" onClick={onBack} className="inline-flex items-center gap-2 min-h-11 text-sm text-text-secondary hover:text-text-primary transition-colors">
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      Back to organizations
    </button>
  );

  if (org.isPending) {
    return (
      <div className="space-y-4">
        {back}
        <LoadingState label="Loading organization…" />
      </div>
    );
  }
  if (org.isError) {
    return (
      <div className="space-y-4">
        {back}
        <EmptyState
          icon={<SearchX className="h-9 w-9" aria-hidden="true" />}
          title="Couldn't load this organization"
          description={mapErrorToUserMessage(org.error, 'Check your connection, then try again.')}
          cta={{ label: RETRY_LABEL, onClick: () => void org.refetch() }}
        />
      </div>
    );
  }

  const data = org.data;
  const verified = !!data.verifiedAt;
  const statusText = orgStatusLabel(data.status);

  const setStatus = (status: 'active' | 'suspended') => () => setOrganizationStatus(organizationId, status);
  const ownIds = new Set(data.festivals.map((f) => f.id));
  const liveFestivals = data.festivals.filter((f) => !f.deleted);
  const movable = (festivals.data ?? []).filter((f) => !ownIds.has(f.id));
  const moving = movable.find((f) => f.id === moveId);

  return (
    <div className="space-y-6">
      {back}
      <div className="space-y-2">
        <h2 ref={headingRef} tabIndex={-1} data-focus-sink className="type-heading text-text-primary break-words">
          {data.name}
        </h2>
        <p className="text-sm text-text-secondary">
          <span className="capitalize">{data.kind}</span>. Status: {statusText}. {verified ? 'Verified: it publishes without review.' : 'Not verified: every first publish needs your review.'}
        </p>
        {data.website && <p className="break-all text-xs text-text-muted">{data.website}</p>}
        <div className="flex flex-wrap gap-2">
          {data.status !== 'active' && (
            <button type="button" disabled={busy} className={smallButton} onClick={() => void act(setStatus('active'), 'Organization is active.', "Couldn't activate it. Try again.")}>
              {data.status === 'pending' ? 'Activate' : 'Activate again'}
            </button>
          )}
          {data.status !== 'suspended' && (
            <button
              type="button"
              disabled={busy}
              className={smallButton}
              onClick={() => setSuspending(true)}
            >
              Suspend
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            className={smallButton}
            onClick={() =>
              setPending({
                title: verified ? `Remove verification from ${data.name}?` : `Verify ${data.name}?`,
                description: verified
                  ? 'Its next festivals need your review before they go live.'
                  : 'A verified organization publishes its festivals without your review.',
                label: verified ? 'Remove verification' : 'Verify',
                successMessage: verified ? 'Verification removed.' : 'Organization verified.',
                run: () => setOrganizationVerified(organizationId, !verified),
              })
            }
          >
            {verified ? 'Remove verification' : 'Verify'}
          </button>
        </div>
      </div>

      <form onSubmit={rename} aria-label="Rename organization" className="grid grid-cols-1 gap-3 rounded-xl border border-glass-border bg-bg-card/60 p-4 md:grid-cols-[1fr_auto] md:items-end">
        <label className="flex flex-col gap-1 text-xs text-text-muted">
          New name
          <input required minLength={2} maxLength={80} value={newName} onChange={(e) => setNewName(e.target.value)} placeholder={data.name} className={`${INPUT_CLASS} min-h-11`} />
          {verified && <span>Owners cannot rename a verified organization. Only you can.</span>}
        </label>
        <button type="submit" disabled={busy || newName.trim().length < 2 || newName.trim() === data.name} className={smallButton}>
          Rename
        </button>
      </form>

      <section aria-label="Usage" className="space-y-1">
        <h3 className="type-label text-text-primary">Usage</h3>
        <p className="text-sm text-text-secondary">
          {pluralize(data.usage.festivals, 'festival')} ({pluralize(data.usage.drafts, 'draft')}). {pluralize(data.usage.announcementsThisMonth, 'announcement')} this month.{' '}
          {Math.round((data.usage.uploadedBytes / (1024 * 1024)) * 10) / 10} MB of site-plan images stored.
        </p>
      </section>

      <section aria-label="Members" className="space-y-3">
        <h3 id="org-members-heading" tabIndex={-1} data-focus-sink className="type-label text-text-primary">
          Members ({data.members.length})
        </h3>
        {data.members.length === 0 ? (
          <p className="text-sm text-text-muted">No members yet. Add the owner by email below.</p>
        ) : (
          <ul className="list-none space-y-2 p-0">
            {data.members.map((m, i, all) => (
              <li key={m.userId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-glass-border p-3">
                <div className="min-w-0">
                  <p className="break-all text-sm text-text-primary">{m.email ?? m.username}</p>
                  <p className="text-xs text-text-muted">
                    <span className="capitalize">{m.role}</span>
                    {m.active ? '' : '. Account is not active.'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  data-org-member-remove={m.userId}
                  className={smallButton}
                  aria-label={`Remove ${m.email ?? m.username}`}
                  onClick={() =>
                    setPending({
                      focus: {
                        next: all.length > 1 ? `[data-org-member-remove="${CSS.escape((all[i + 1] ?? all[i - 1])!.userId)}"]` : null,
                        fallback: 'org-members-heading',
                      },
                      title: `Remove ${m.email ?? m.username}?`,
                      description: `They lose access to ${data.name}. You can add them again later.`,
                      label: 'Remove',
                      successMessage: 'Member removed.',
                      destructive: true,
                      run: () => reauth(() => removeOrganizationMember(organizationId, m.userId)),
                    })
                  }
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}

        {data.pending.length > 0 && (
          <>
            <h4 className="text-sm font-semibold text-text-primary">Waiting to join ({data.pending.length})</h4>
            <ul className="list-none space-y-2 p-0">
              {data.pending.map((p) => (
                <li key={p.email} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-glass-border p-3">
                  <div className="min-w-0">
                    <p className="break-all text-sm text-text-primary">{p.email}</p>
                    <p className="text-xs text-text-muted">
                      <span className="capitalize">{p.role}</span>.{' '}
                      {p.expired
                        ? 'Expired: they can no longer join with this invitation. Add them again to send a new one.'
                        : 'Joins when they sign in with this email and confirm it.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    className={smallButton}
                    aria-label={`Remove ${p.email} from the waiting list`}
                    onClick={() =>
                      setPending({
                        title: `Remove ${p.email}?`,
                        description: 'They will not join this organization unless you add them again.',
                        label: 'Remove',
                        successMessage: 'Removed from the waiting list.',
                        destructive: true,
                        run: () => reauth(() => removePendingMember(organizationId, p.email)),
                      })
                    }
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}

        <form onSubmit={addMember} aria-label="Add a member" className="grid grid-cols-1 gap-3 rounded-xl border border-glass-border bg-bg-card/60 p-4 md:grid-cols-[1fr_auto_auto] md:items-end">
          <label className="flex flex-col gap-1 text-xs text-text-muted">
            Member email
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} placeholder="name@venue.example" className={`${INPUT_CLASS} min-h-11`} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-text-muted">
            Role
            <select value={role} onChange={(e) => setRole(e.target.value as OrgRole)} className={`${INPUT_CLASS} min-h-11`}>
              {ROLES.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
          <Button size="sm" type="submit" disabled={busy || !email.trim()}>
            Add member
          </Button>
        </form>
      </section>

      <section aria-label="Festivals" className="space-y-3">
        <h3 id="org-festivals-heading" tabIndex={-1} data-focus-sink className="type-label text-text-primary">
          Festivals ({liveFestivals.length})
        </h3>
        <ul className="list-none space-y-2 p-0">
          {liveFestivals.map((f, i, all) => (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-glass-border p-3">
                <div className="min-w-0">
                  <p className="text-sm text-text-primary">{f.name}</p>
                  <p className="text-xs text-text-muted">{organizerFestivalStatus(f).chip}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={smallButton} aria-label={`Open ${f.name}`} onClick={() => setAdminSearch({ tab: 'festivals', festival: f.id })}>
                    Open
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    data-org-handback={f.id}
                    className={smallButton}
                    aria-label={`Hand ${f.name} back to Festie`}
                    onClick={() =>
                      setPending({
                        focus: {
                          next: all.length > 1 ? `[data-org-handback="${CSS.escape((all[i + 1] ?? all[i - 1])!.id)}"]` : null,
                          fallback: 'org-festivals-heading',
                        },
                        title: `Hand ${f.name} back to Festie?`,
                        description: `Only Festie admins can edit it again. ${data.name} loses access to it.`,
                        label: 'Hand back',
                        successMessage: 'Festival handed back to Festie.',
                        destructive: true,
                        run: () => reauth(() => handBackFestival(organizationId, f.id)),
                      })
                    }
                  >
                    Hand back
                  </button>
                </div>
              </li>
            ))}
        </ul>
        {liveFestivals.length === 0 && <p className="text-sm text-text-muted">No festivals yet.</p>}
        {data.status !== 'active' ? (
          <p className="text-sm text-text-muted">Activate the organization to move a festival into it.</p>
        ) : (
        <div className="grid grid-cols-1 gap-3 rounded-xl border border-glass-border bg-bg-card/60 p-4 md:grid-cols-[1fr_auto] md:items-end">
          <div className="flex flex-col gap-1">
            <label className="flex flex-col gap-1 text-xs text-text-muted">
              Move a festival here
              <select value={moveId} onChange={(e) => setMoveId(e.target.value)} className={`${INPUT_CLASS} min-h-11`}>
                <option value="">Choose a festival</option>
                {movable.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
            {festivals.isPending ? (
              <p role="status" className="text-xs text-text-muted">
                Loading festivals…
              </p>
            ) : festivals.isError ? (
              <p role="alert" className="text-xs text-text-danger">
                Couldn't load the festival list.{' '}
                <button type="button" className="min-h-11 underline" onClick={() => void festivals.refetch()}>
                  Try again
                </button>
              </p>
            ) : movable.length === 0 ? (
              <p className="text-xs text-text-muted">No other festivals to move.</p>
            ) : null}
          </div>
          <button
            type="button"
            disabled={busy || !moving}
            className={smallButton}
            onClick={() =>
              moving &&
              setPending({
                title: `Move ${moving.name} to ${data.name}?`,
                description: `Its members can then edit it. ${moving.published ? 'It is live, and it stays live.' : 'It is a draft.'} Nothing else changes.`,
                label: 'Move festival',
                successMessage: 'Festival moved.',
                run: async () => {
                  const moved = await reauth(() => transferFestival(organizationId, moving.id));
                  if (moved !== null) setMoveId('');
                  return moved;
                },
              })
            }
          >
            Move festival
          </button>
        </div>
        )}
      </section>

      <PromptDialog
        open={suspending}
        onOpenChange={setSuspending}
        title={`Suspend ${data.name}?`}
        description="Its members cannot save changes. Its live festivals stay visible to attendees. Write why: the reason stays in the audit log."
        placeholder="Why is it suspended?"
        confirmLabel="Suspend"
        maxLength={500}
        busy={busy}
        onConfirm={(reason) => {
          setSuspending(false);
          return act(() => setOrganizationStatus(organizationId, 'suspended', reason.trim()), 'Organization is suspended.', "Couldn't suspend it. Try again.");
        }}
      />
      <ConfirmDialog
        open={!!pending}
        onOpenChange={(o) => !o && setPending(null)}
        title={pending?.title ?? ''}
        description={pending?.description}
        confirmLabel={pending?.label ?? 'Confirm'}
        destructive={pending?.destructive}
        busy={busy}
        onConfirm={confirm}
      />
    </div>
  );
}

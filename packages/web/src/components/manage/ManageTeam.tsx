import React, { useEffect, useId, useState } from 'react';
import Button from '../ui/Button';
import { useQueryClient } from '@tanstack/react-query';
import { withReauth } from '@festie/shared/services/admin';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import {
  addManageMember,
  changeManageMemberRole,
  describeUpload,
  removeManageInvitation,
  removeManageMember,
  type ManageOrganization,
  type OrgRole,
} from '@festie/shared/services/organizer';
import { useReauthPrompt } from '../../hooks/useReauthPrompt';
import { useToast } from '../../lib/toastContext';
import ConfirmDialog from '../ui/ConfirmDialog';
import Select from '../ui/Select';
import EmptyState from '../ui/EmptyState';
import LoadingState from '../ui/LoadingState';
import { INPUT_CLASS } from '../admin/adminStyles';
import { adminKeys, useManageOrganization } from '../admin/adminQueries';
import ManageOrgProfile from './ManageOrgProfile';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';

interface Props {
  organization: ManageOrganization;
  /** Tells the page whether this screen holds unsaved text, so a tab or organization switch can ask first. */
  onDirtyChange?: (dirty: boolean) => void;
}

type Pending = { title: string; description: string; label: string; done: string; run: () => Promise<unknown> } | null;

// An owner adds and changes editors and viewers only. Owners are Festie's to set (plan-v3 3.3).
const ROLES: ReadonlyArray<{ value: OrgRole; label: string }> = [
  { value: 'editor', label: 'Editor' },
  { value: 'viewer', label: 'Viewer' },
];

const ROLE_LABEL: Record<OrgRole, string> = { owner: 'Owner', editor: 'Editor', viewer: 'Viewer' };

const ROLE_TEXT: Record<OrgRole, string> = {
  owner: 'Owner. Can do everything, including the team.',
  editor: 'Editor. Can change festivals.',
  viewer: 'Viewer. Can look but not change.',
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The team screen of /manage: profile, members, invitations and storage of one organization (plan-v3 5.7). */
export default function ManageTeam({ organization, onDirtyChange }: Props) {
  const queryClient = useQueryClient();
  const { toast, toastError } = useToast();
  const { askPassword, reauthDialog } = useReauthPrompt();
  const detail = useManageOrganization(organization.id);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<OrgRole>('editor');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Pending>(null);
  const [tried, setTried] = useState(false);
  // The member whose last role change failed; their Select snaps back to the saved role, so say so beside it.
  const [roleFailedFor, setRoleFailedFor] = useState<string | null>(null);
  const [profileDirty, setProfileDirty] = useState(false);
  const emailId = useId();
  const dirty = profileDirty || email.trim() !== '';
  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);

  const reauth = <T,>(run: () => Promise<T>) => withReauth(run, askPassword, { retryWrongPassword: true });
  const refresh = () => queryClient.invalidateQueries({ queryKey: adminKeys.manageOrganization(organization.id) });

  const act = async <T,>(run: () => Promise<T>, done: string | ((result: T) => string), fail: string, warn?: (result: T) => boolean) => {
    setBusy(true);
    try {
      const result = await run();
      if (result === null) return;
      toast(typeof done === 'function' ? done(result) : done, warn?.(result) ? 'warning' : 'success');
      await refresh();
      return true;
    } catch (err) {
      toastError(err, fail);
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (detail.isPending) return <LoadingState label="Loading team…" />;
  if (detail.isError) {
    return (
      <EmptyState
        headingLevel={3}
        illustration="loadError"
        title="Couldn't load your team"
        description={mapErrorToUserMessage(detail.error, 'Check your connection, then try again.')}
        cta={{ label: RETRY_LABEL, onClick: () => void detail.refetch() }}
      />
    );
  }

  const data = detail.data;
  const isOwner = data.role === 'owner' || data.role === 'admin';
  const suspended = data.status === 'suspended';
  const canManage = isOwner && data.status === 'active';
  const emailError = tried && !EMAIL_PATTERN.test(email.trim());
  const owners = data.members.filter((m) => m.role === 'owner' && m.active).flatMap((m) => (m.name ? [m.name] : []));

  const addMember = async (event: React.FormEvent) => {
    event.preventDefault();
    const address = email.trim().toLowerCase();
    setTried(true);
    if (!EMAIL_PATTERN.test(address)) return;
    await act(
      async () => {
        const added = await reauth(() => addManageMember(organization.id, { email: address, role }));
        if (added !== null) setEmail('');
        return added;
      },
      (added) =>
        added?.emailed === false
          ? 'Added, but the email could not be sent. Tell them to sign in with this address.'
          : 'Added. They get one email, and join when they sign in with this address and confirm it.',
      "Couldn't add them. Try again.",
      (added) => added?.emailed === false,
    );
  };

  const confirm = async () => {
    if (!pending) return;
    const { run, done } = pending;
    setPending(null);
    await act(run, done, "Couldn't finish that. Try again.");
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h3 className="type-heading min-w-0 break-words text-text-primary">{data.displayName || data.name}</h3>
        <p className="text-sm text-text-secondary">
          {data.role === 'owner'
            ? 'You are an owner.'
            : data.role === 'admin'
              ? 'You are a Festie admin.'
              : `You are ${data.role === 'editor' ? 'an editor' : 'a viewer'}.`}{' '}
          {!isOwner && `Only an owner of ${data.name} can change the team${owners.length > 0 ? `: ${owners.join(', ')}` : ''}.`}
        </p>
        {suspended && (
          <p role="alert" className="text-sm text-accent-amber">
            Your organization&apos;s access is paused. Your live festivals stay visible to attendees.{' '}
            <a href="mailto:support@festie.us" className="underline">
              Contact Festie
            </a>
          </p>
        )}
      </div>

      <section aria-label="Organization" className="space-y-3">
        <h3 className="type-label text-text-primary">Organization</h3>
        <ManageOrgProfile organization={data} canEdit={isOwner && !suspended} onDirtyChange={setProfileDirty} />
        <p className="text-xs text-text-muted">{describeUpload(data.upload)}</p>
      </section>

      <section aria-label="Members" className="space-y-3">
        <h3 className="type-label text-text-primary">Members ({data.members.length})</h3>
        <ul id="member-roles" className="list-none space-y-0.5 p-0 text-xs text-text-muted">
          {(Object.keys(ROLE_TEXT) as OrgRole[]).map((r) => (
            <li key={r}>{ROLE_TEXT[r]}</li>
          ))}
        </ul>
        <ul className="list-none space-y-2 p-0">
          {data.members.map((m) => {
            const label = m.name ?? m.email ?? 'A teammate';
            const editable = canManage && m.role !== 'owner';
            return (
              <li key={m.userId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-glass-border p-3">
                <div className="min-w-0">
                  <p className="break-all text-sm text-text-primary">{label}</p>
                  {m.name && m.email && <p className="break-all text-xs text-text-muted">{m.email}</p>}
                  <p className="text-xs text-text-muted">
                    <span className="rounded-full border border-glass-border px-2 py-0.5 text-text-secondary">
                      {ROLE_LABEL[m.role]}
                    </span>{' '}
                    Added by {m.addedBy}.{m.active ? '' : ' Not active yet.'}
                  </p>
                </div>
                {editable && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      aria-label={`Role of ${label}`}
                      value={m.role}
                      disabled={busy}
                      onChange={async (e) => {
                        const next = e.target.value as OrgRole;
                        const ok = await act(() => reauth(() => changeManageMemberRole(organization.id, m.userId, next)), 'Role changed.', "Couldn't change the role. Try again.");
                        setRoleFailedFor(ok === false ? m.userId : null);
                      }}
                      className="w-auto"
                    >
                      {ROLES.map((r) => (
                        <option key={r.value} value={r.value}>
                          {r.label}
                        </option>
                      ))}
                    </Select>
                    {roleFailedFor === m.userId && (
                      <span role="alert" className="text-xs text-text-danger">
                        Role not changed. It is still {ROLE_LABEL[m.role]}.
                      </span>
                    )}
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      aria-label={`Remove ${label}`}
                      onClick={() =>
                        setPending({
                          title: `Remove ${label}?`,
                          description: `They lose access to ${data.name} at once. You can add them again later.`,
                          label: 'Remove',
                          done: `Removed ${label}.`,
                          run: () => reauth(() => removeManageMember(organization.id, m.userId)),
                        })
                      }
                    >
                      Remove
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        {isOwner && data.pending.length > 0 && (
          <>
            <h4 className="text-sm font-semibold text-text-primary">Waiting to join ({data.pending.length})</h4>
            <ul className="list-none space-y-2 p-0">
              {data.pending.map((p) => (
                <li key={p.email} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-glass-border p-3">
                  <div className="min-w-0">
                    <p className="break-all text-sm text-text-primary">{p.email}</p>
                    <p className="text-xs text-text-muted">
                      {p.role === 'viewer' ? 'Viewer' : p.role === 'editor' ? 'Editor' : 'Owner'}. Added by {p.addedBy}.{' '}
                      {p.expired
                        ? 'Expired: they can no longer join with this invitation. Add them again to send a new one.'
                        : 'Joins when they sign in with this email and confirm it.'}
                    </p>
                  </div>
                  {canManage && p.role !== 'owner' && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      aria-label={`Remove ${p.email} from the waiting list`}
                      onClick={() =>
                        setPending({
                          title: `Remove ${p.email}?`,
                          description: 'They will not join unless you add them again.',
                          label: 'Remove',
                          done: `Removed ${p.email} from the waiting list.`,
                          run: () => reauth(() => removeManageInvitation(organization.id, p.email)),
                        })
                      }
                    >
                      Remove
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}

        {canManage && (
          <form onSubmit={addMember} noValidate aria-label="Add a member" className="grid grid-cols-1 gap-3 rounded-xl border border-glass-border bg-bg-card/60 p-4 md:grid-cols-[1fr_auto_auto] md:items-end">
            <label className="flex flex-col gap-1 text-xs text-text-muted">
              <span>
                Email <span aria-hidden="true">(required)</span>
              </span>
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} placeholder="name@venue.example" aria-invalid={emailError || undefined} aria-describedby={emailError ? `${emailId}-error` : undefined} className={`${INPUT_CLASS} min-h-11`} />
              {emailError && (
                <span id={`${emailId}-error`} role="alert" className="text-text-danger">
                  Enter an email address like name@example.com.
                </span>
              )}
            </label>
            <label className="flex flex-col gap-1 text-xs text-text-muted">
              Role
              <Select value={role} onChange={(e) => setRole(e.target.value as OrgRole)} aria-describedby="member-roles">
                {ROLES.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </Select>
            </label>
            <Button size="sm" type="submit" isLoading={busy} disabled={!email.trim()}>
              Add member
            </Button>
          </form>
        )}
        {isOwner && data.status === 'pending' && (
          <p className="text-sm text-text-muted">Adding people unlocks when Festie approves your organization.</p>
        )}
      </section>

      <ConfirmDialog
        open={!!pending}
        onOpenChange={(o) => !o && setPending(null)}
        title={pending?.title ?? ''}
        description={pending?.description}
        confirmLabel={pending?.label ?? 'Confirm'}
        destructive
        busy={busy}
        onConfirm={confirm}
      />
      {reauthDialog}
    </div>
  );
}

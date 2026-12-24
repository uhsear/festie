import React, { useEffect, useId, useState } from 'react';
import Button from '../ui/Button';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useAuthStore } from '@festie/shared/stores/authStore';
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
import { INPUT_CLASS, PANEL_CLASS } from '../admin/adminStyles';
import { adminKeys, useManageOrganization } from '../admin/adminQueries';
import ManageOrgProfile from './ManageOrgProfile';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import {
  MANAGE_TEAM_COPY as COPY,
  TEAM_EMAIL_PATTERN as EMAIL_PATTERN,
  TEAM_ROLES as ROLES,
  TEAM_ROLE_LABEL as ROLE_LABEL,
  TEAM_ROLE_TEXT as ROLE_TEXT,
  canChangeTeamMember,
} from '@festie/shared/constants/manageTeamCopy';

interface Props {
  organization: ManageOrganization;
  /** Tells the page whether this screen holds unsaved text, so a tab or organization switch can ask first. */
  onDirtyChange?: (dirty: boolean) => void;
}

type Pending = { title: string; description: string; label: string; done: string; run: () => Promise<unknown> } | null;

/** The team screen of /manage: profile, members, invitations and storage of one organization (plan-v3 5.7). */
export default function ManageTeam({ organization, onDirtyChange }: Props) {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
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

  if (detail.isPending) return <LoadingState label={COPY.loading} />;
  if (detail.isError) {
    return (
      <EmptyState
        headingLevel={3}
        illustration="loadError"
        title={COPY.loadError.title}
        description={mapErrorToUserMessage(detail.error, COPY.loadError.fallback)}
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
  // The name comes from the store: the team query can still hold the row from before the person saved a name.
  const needsName = !!user && !user.name && data.members.some((m) => m.userId === user.id);

  const addMember = async (event: React.FormEvent) => {
    event.preventDefault();
    const address = email.trim().toLowerCase();
    setTried(true);
    if (!EMAIL_PATTERN.test(address)) return;
    await act(
      async () => {
        const added = await reauth(() => addManageMember(organization.id, { email: address, role }));
        if (added !== null) {
          setEmail('');
          setTried(false);
        }
        return added;
      },
      (added) =>
        added?.emailed === false
          ? COPY.addedNoEmail
          : COPY.added,
      COPY.addFailed,
      (added) => added?.emailed === false,
    );
  };

  const confirm = async () => {
    if (!pending) return;
    const { run, done } = pending;
    setPending(null);
    await act(run, done, COPY.actionFailed);
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h3 className="type-heading min-w-0 break-words text-text-primary">{data.displayName || data.name}</h3>
        <p className="text-sm text-text-secondary">
          {COPY.youAre(data.role)} {!isOwner && COPY.ownersOnly(data.name, owners)}
        </p>
        {suspended && (
          <p role="alert" className="text-sm text-accent-amber">
            {COPY.suspended}{' '}
            <a href="mailto:support@festie.us" className="underline">
              {COPY.contactFestie}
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
        <h3 className="type-label text-text-primary">{COPY.members(data.members.length)}</h3>
        <ul id="member-roles" className="list-none space-y-0.5 p-0 text-xs text-text-muted">
          {(Object.keys(ROLE_TEXT) as OrgRole[]).map((r) => (
            <li key={r}>{ROLE_TEXT[r]}</li>
          ))}
        </ul>
        {needsName && (
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-text-secondary">
            <span>{COPY.noDisplayName}</span>
            <Link to="/account" hash="profile" className="inline-flex min-h-11 items-center text-accent-aqua underline">
              {COPY.addDisplayName}
            </Link>
          </p>
        )}
        <ul className="list-none space-y-2 p-0">
          {data.members.map((m) => {
            const name = m.userId === user?.id ? user.name || m.name : m.name;
            const label = name ?? m.email ?? COPY.teammate;
            const editable = canChangeTeamMember(canManage, m.role);
            return (
              <li key={m.userId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-glass-border p-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="break-all text-sm text-text-primary">{label}</p>
                    {m.userId === user?.id && (
                      <span className="rounded-full bg-accent-aqua/20 px-2 py-0.5 text-xs text-accent-aqua">{COPY.you}</span>
                    )}
                  </div>
                  {name && m.email && <p className="break-all text-xs text-text-muted">{m.email}</p>}
                  <p className="text-xs text-text-muted">
                    <span className="rounded-full border border-glass-border px-2 py-0.5 text-text-secondary">
                      {ROLE_LABEL[m.role]}
                    </span>{' '}
                    {COPY.addedBy(m.addedBy, m.active)}
                  </p>
                </div>
                {editable && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      aria-label={COPY.roleOf(label)}
                      value={m.role}
                      disabled={busy}
                      onChange={async (e) => {
                        const next = e.target.value as OrgRole;
                        const ok = await act(() => reauth(() => changeManageMemberRole(organization.id, m.userId, next)), COPY.roleChanged, COPY.roleChangeFailed);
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
                        {COPY.roleNotChanged(ROLE_LABEL[m.role])}
                      </span>
                    )}
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      aria-label={COPY.removeA11y(label)}
                      onClick={() =>
                        setPending({
                          title: COPY.removeTitle(label),
                          description: COPY.removeMemberBody(data.name),
                          label: COPY.remove,
                          done: COPY.removedMember(label),
                          run: () => reauth(() => removeManageMember(organization.id, m.userId)),
                        })
                      }
                    >
                      {COPY.remove}
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        {isOwner && data.pending.length > 0 && (
          <>
            <h4 className="text-sm font-semibold text-text-primary">{COPY.waiting(data.pending.length)}</h4>
            <ul className="list-none space-y-2 p-0">
              {data.pending.map((p) => (
                <li key={p.email} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-glass-border p-3">
                  <div className="min-w-0">
                    <p className="break-all text-sm text-text-primary">{p.email}</p>
                    <p className="text-xs text-text-muted">
                      {COPY.invitationRole(p.role)}. {COPY.invitationAddedBy(p.addedBy)}{' '}
                      {p.expired ? COPY.invitationExpired : COPY.invitationLive}
                    </p>
                  </div>
                  {canChangeTeamMember(canManage, p.role) && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      aria-label={COPY.removeInvitationA11y(p.email)}
                      onClick={() =>
                        setPending({
                          title: COPY.removeTitle(p.email),
                          description: COPY.removeInvitationBody,
                          label: COPY.remove,
                          done: COPY.removedInvitation(p.email),
                          run: () => reauth(() => removeManageInvitation(organization.id, p.email)),
                        })
                      }
                    >
                      {COPY.remove}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}

        {canManage && (
          <form onSubmit={addMember} noValidate aria-label={COPY.addForm} className={`grid grid-cols-1 gap-3 ${PANEL_CLASS} p-4 md:grid-cols-[1fr_auto_auto] md:items-end`}>
            <label className="flex flex-col gap-1 text-xs text-text-muted">
              <span>
                {COPY.emailLabel} <span aria-hidden="true">(required)</span>
              </span>
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} placeholder={COPY.emailPlaceholder} aria-invalid={emailError || undefined} aria-describedby={emailError ? `${emailId}-error` : undefined} className={`${INPUT_CLASS} min-h-11`} />
              {emailError && (
                <span id={`${emailId}-error`} role="alert" className="text-text-danger">
                  {COPY.emailInvalid}
                </span>
              )}
            </label>
            <label className="flex flex-col gap-1 text-xs text-text-muted">
              {COPY.roleLabel}
              <Select value={role} onChange={(e) => setRole(e.target.value as OrgRole)} aria-describedby="member-roles">
                {ROLES.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </Select>
            </label>
            <Button size="sm" type="submit" isLoading={busy} disabled={!email.trim()}>
              {COPY.addMember}
            </Button>
          </form>
        )}
        {isOwner && data.status === 'pending' && (
          <p className="text-sm text-text-muted">{COPY.pendingApproval}</p>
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

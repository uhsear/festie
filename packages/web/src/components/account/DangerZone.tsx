import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import {
  useAuthStore,
  ACCOUNT_DELETION_EXPLAINER,
  accountDeletionNotice,
} from '@festie/shared/stores/authStore';
import { useCrewStore } from '@festie/shared/stores/crewStore';
import { crewCopy, ownedCrewsForDeletion } from '@festie/shared/utils/crewManage';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { withReauth } from '@festie/shared/services/admin';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { ACCOUNT_COPY, DATA_COPY } from '@festie/shared/constants';
import { exportErrorMessage } from '@festie/shared/services/account';
import { useToast } from '../../lib/toastContext';
import { useIdentities } from '../../hooks/useIdentities';
import { useReauthPrompt } from '../../hooks/useReauthPrompt';
import { downloadExport } from '../../lib/downloadExport';
import Button from '../ui/Button';
import Input from '../ui/Input';
import { AlertTriangle, Download } from 'lucide-react';
import { Card } from '../ui/Card';
import Select from '../ui/Select';

export default function DangerZone() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const deleteAccount = useAuthStore((s) => s.deleteAccount);
  const userId = useAuthStore((s) => s.user?.id);
  const crews = useCrewStore((s) => s.crews);
  const loadCrews = useCrewStore((s) => s.loadCrews);
  const [newOwners, setNewOwners] = useState<Record<string, string>>({});
  const offlineMode = useUIStore((s) => s.offlineMode);
  const { data: identities, isError: identitiesFailed, refetch: refetchIdentities } = useIdentities();
  const providerOnly = identities?.hasPassword === false;
  // Hold the password field until the sign-in methods load, so a provider-only user is never asked for one.
  const identitiesPending = !identities && !identitiesFailed;
  const { ask, reauthDialog } = useReauthPrompt({
    hasPassword: !providerOnly,
    linked: identities?.identities.map((i) => i.provider),
  });

  const [deletePassword, setDeletePassword] = useState('');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  // Without the crew list an owner would delete with no choice of who takes over, so deleting waits for it.
  const [crewsFailed, setCrewsFailed] = useState(false);
  const [crewsLoading, setCrewsLoading] = useState(false);
  const deleteFormRef = useRef<HTMLFormElement>(null);
  const triggerRef = useRef<HTMLDivElement>(null);

  const fetchCrews = () => {
    setCrewsFailed(false);
    setCrewsLoading(true);
    loadCrews()
      .catch(() => setCrewsFailed(true))
      .finally(() => setCrewsLoading(false));
  };

  useEffect(() => {
    if (showDeleteConfirm && crews.length === 0) fetchCrews();
    // Load once per open; the crew list is the store's, not this form's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showDeleteConfirm]);

  const { handover, soloCount } = useMemo(
    () => (userId ? ownedCrewsForDeletion(crews, userId) : { handover: [], soloCount: 0 }),
    [crews, userId],
  );

  useEffect(() => {
    if (showDeleteConfirm) deleteFormRef.current?.querySelector('input')?.focus();
  }, [showDeleteConfirm]);

  const handleDownloadFirst = async () => {
    setDownloading(true);
    try {
      await downloadExport();
      toast(DATA_COPY.done, 'success');
    } catch (err) {
      toast(exportErrorMessage(err), 'error');
    } finally {
      setDownloading(false);
    }
  };

  const handleDelete = async () => {
    if (!providerOnly && !deletePassword) return;
    if (crewsFailed || crewsLoading || identitiesPending) return;

    setDeleting(true);
    try {
      const choices = handover.map((h) => ({
        crewId: h.crew.id,
        newOwnerId: newOwners[h.crew.id] ?? h.defaultOwnerId,
      }));
      // A provider-only account sends no password; the server needs a recent provider re-auth instead.
      const outcome = providerOnly
        ? await withReauth(() => deleteAccount(undefined, choices), ask)
        : await deleteAccount(deletePassword, choices);
      if (!outcome) return;
      toast(accountDeletionNotice(outcome.deletionDate), 'info', 10000);
      navigate({ to: '/login' });
    } catch (err) {
      setDeleteError(mapErrorToUserMessage(err, ACCOUNT_COPY.deleteFailed));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      {/* Delete account section */}
      <Card variant="section" className="space-y-3" role="region" aria-labelledby="danger-zone-heading">
        <div className="flex gap-2 rounded-xl border border-accent-coral/40 bg-accent-coral/10 p-3">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-accent-coral" aria-hidden="true" />
          <div className="space-y-1">
            <h3 id="danger-zone-heading" className="text-sm font-semibold text-text-danger">
              {ACCOUNT_COPY.deleteTitle}
            </h3>
            <p className="text-sm text-text-muted">{ACCOUNT_DELETION_EXPLAINER}</p>
          </div>
        </div>

        {!showDeleteConfirm ? (
          <div ref={triggerRef}>
            <Button
              variant="danger"
              fullWidth
              onClick={() => setShowDeleteConfirm(true)}
              className="min-h-[44px]"
            >
              {ACCOUNT_COPY.deleteButton}
            </Button>
          </div>
        ) : (
          <form
            ref={deleteFormRef}
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if ((providerOnly || deletePassword) && !deleting) handleDelete();
            }}
          >
            <div className="rounded-xl border border-accent-coral/40 p-3">
              <p className="text-sm font-semibold text-text-danger">{ACCOUNT_COPY.deletedAfter30Days}</p>
              <p className="text-sm text-text-muted">{ACCOUNT_COPY.deleteConfirmBody}</p>
            </div>
            {handover.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-sm font-semibold text-text-primary">{crewCopy.deleteOwnedTitle}</h4>
                <p className="text-sm text-text-muted">{crewCopy.deleteOwnedBody}</p>
                {handover.map((h) => (
                  <label key={h.crew.id} className="block text-sm text-text-secondary">
                    {crewCopy.newOwnerFor(h.crew.name)}
                    <Select
                      className="mt-1 block px-2"
                      value={newOwners[h.crew.id] ?? h.defaultOwnerId}
                      onChange={(e) => setNewOwners((prev) => ({ ...prev, [h.crew.id]: e.target.value }))}
                    >
                      {h.candidates.map((m) => (
                        <option key={m.userId} value={m.userId}>
                          {m.name || m.username}
                        </option>
                      ))}
                    </Select>
                  </label>
                ))}
              </div>
            )}
            {soloCount > 0 && <p className="text-sm text-text-muted">{crewCopy.deleteSolo(soloCount)}</p>}
            {crewsFailed && (
              <div className="flex items-center justify-between gap-3">
                <p role="alert" className="text-sm text-text-danger">{ACCOUNT_COPY.crewsLoadFailed}</p>
                <Button type="button" variant="ghost" size="sm" className="min-h-[44px]" onClick={fetchCrews}>
                  {ACCOUNT_COPY.tryAgain}
                </Button>
              </div>
            )}
            {crewsLoading && (
              <p role="status" className="text-sm text-text-muted">{ACCOUNT_COPY.crewsChecking}</p>
            )}
            {identitiesFailed && !identities && (
              <div className="flex items-center justify-between gap-3">
                <p role="alert" className="text-sm text-text-danger">{ACCOUNT_COPY.identitiesLoadFailed}</p>
                <Button type="button" variant="ghost" size="sm" className="min-h-[44px]" onClick={() => void refetchIdentities()}>
                  {ACCOUNT_COPY.tryAgain}
                </Button>
              </div>
            )}
            {!providerOnly && !identitiesPending && (
            <Input
              label={ACCOUNT_COPY.deletePasswordLabel}
              type="password"
              isPassword
              value={deletePassword}
              onChange={(e) => {
                setDeletePassword(e.target.value);
                setDeleteError(null);
              }}
              autoComplete="current-password"
              error={deleteError ?? undefined}
            />
            )}
            {providerOnly && deleteError && (
              <p role="alert" className="text-sm text-text-danger">{deleteError}</p>
            )}

            <Button
              type="button"
              variant="secondary"
              fullWidth
              isLoading={downloading}
              disabled={deleting || offlineMode}
              aria-describedby={offlineMode ? ACCOUNT_COPY.offlineNoteId : undefined}
              onClick={handleDownloadFirst}
              className="min-h-[44px]"
            >
              <Download className="w-4 h-4 mr-2" aria-hidden="true" />
              {DATA_COPY.downloadFirst}
            </Button>

            <div className="flex gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setShowDeleteConfirm(false);
                  setDeletePassword('');
                  setDeleteError(null);
                  // The form unmounts; hand focus back to the trigger it replaces.
                  requestAnimationFrame(() => triggerRef.current?.querySelector('button')?.focus());
                }}
                className="flex-1 min-h-[44px]"
              >
                {ACCOUNT_COPY.deleteCancel}
              </Button>
              <Button
                type="submit"
                variant="danger"
                isLoading={deleting}
                disabled={offlineMode || crewsFailed || crewsLoading || identitiesPending || (!providerOnly && !deletePassword)}
                aria-describedby={offlineMode ? ACCOUNT_COPY.offlineNoteId : undefined}
                className="flex-1 min-h-[44px]"
              >
                {ACCOUNT_COPY.deleteConfirm}
              </Button>
            </div>
          </form>
        )}
      </Card>
      {reauthDialog}
    </>
  );
}

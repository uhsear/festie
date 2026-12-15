import React, { useId, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { updateManageOrganization, type ManageOrganizationDetail } from '@festie/shared/services/organizer';
import { useToast } from '../../lib/toastContext';
import { INPUT_CLASS } from '../admin/adminStyles';
import { adminKeys } from '../admin/adminQueries';

interface Props {
  organization: ManageOrganizationDetail;
  /** An owner of an organization that is not suspended may edit. Everyone else reads. */
  canEdit: boolean;
}

const orNull = (value: string) => (value.trim() === '' ? null : value.trim());

/** The profile of the organization: name, the display name teammates and emails use, contact and website. */
export default function ManageOrgProfile({ organization, canEdit }: Props) {
  const queryClient = useQueryClient();
  const id = useId();
  const { toast, toastError } = useToast();
  const [name, setName] = useState(organization.name);
  const [displayName, setDisplayName] = useState(organization.displayName ?? '');
  const [contactEmail, setContactEmail] = useState(organization.contactEmail ?? '');
  const [website, setWebsite] = useState(organization.website ?? '');
  const [busy, setBusy] = useState(false);
  // A verified name is part of the badge: only Festie staff rename it, from the admin organization page (the server enforces the same rule).
  const nameLocked = organization.verified;

  // A refetch can bring values another owner saved. Take them while the form is untouched; keep the typed draft otherwise.
  const server = { name: organization.name, displayName: organization.displayName ?? '', contactEmail: organization.contactEmail ?? '', website: organization.website ?? '' };
  const serverKey = JSON.stringify(server);
  const formKey = JSON.stringify({ name, displayName, contactEmail, website });
  const [base, setBase] = useState(serverKey);
  const applyServer = () => {
    setName(server.name);
    setDisplayName(server.displayName);
    setContactEmail(server.contactEmail);
    setWebsite(server.website);
    setBase(serverKey);
  };
  if (serverKey !== base && (formKey === base || formKey === serverKey)) applyServer();
  const changedElsewhere = serverKey !== base;

  if (!canEdit) {
    return (
      <dl className="grid grid-cols-[8rem_1fr] gap-x-2 gap-y-1 text-sm text-text-secondary">
        <dt className="text-text-muted">Name</dt>
        <dd className="break-words">{organization.name}</dd>
        {organization.displayName && (
          <>
            <dt className="text-text-muted">Display name</dt>
            <dd className="break-words">{organization.displayName}</dd>
          </>
        )}
        {organization.contactEmail && (
          <>
            <dt className="text-text-muted">Contact email</dt>
            <dd className="break-all">{organization.contactEmail}</dd>
          </>
        )}
        {organization.website && (
          <>
            <dt className="text-text-muted">Website</dt>
            <dd className="break-all">
              {/^https?:\/\//i.test(organization.website) ? (
                <a href={organization.website} target="_blank" rel="noreferrer" className="text-accent-aqua underline">
                  {organization.website}
                </a>
              ) : (
                organization.website
              )}
            </dd>
          </>
        )}
      </dl>
    );
  }

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await updateManageOrganization(organization.id, {
        // A locked name stays out of the save: support may have renamed it since this page loaded.
        ...(nameLocked ? {} : { name: name.trim() }),
        displayName: orNull(displayName),
        contactEmail: orNull(contactEmail),
        website: orNull(website),
      });
      toast('Organization saved.', 'success');
      await queryClient.invalidateQueries({ queryKey: adminKeys.manageOrganization(organization.id) });
      await queryClient.invalidateQueries({ queryKey: ['manage', 'me'] });
    } catch (err) {
      toastError(err, "Couldn't save the organization. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} aria-label="Organization profile" className="grid grid-cols-1 gap-3 md:grid-cols-2">
      <div className="flex flex-col gap-1 text-xs text-text-muted">
        <label htmlFor={`${id}-name`}>
          Name <span aria-hidden="true">(required)</span>
        </label>
        <input id={`${id}-name`} required minLength={2} maxLength={80} value={name} disabled={nameLocked} aria-describedby={nameLocked ? `${id}-name-hint` : undefined} onChange={(e) => setName(e.target.value)} className={`${INPUT_CLASS} min-h-11`} />
        {nameLocked && <span id={`${id}-name-hint`}>Verified organizations can only be renamed by Festie support.</span>}
      </div>
      <div className="flex flex-col gap-1 text-xs text-text-muted">
        <label htmlFor={`${id}-display`}>Display name</label>
        <input id={`${id}-display`} minLength={2} maxLength={80} value={displayName} aria-describedby={`${id}-display-hint`} onChange={(e) => setDisplayName(e.target.value)} className={`${INPUT_CLASS} min-h-11`} />
        <span id={`${id}-display-hint`}>Teammates and emails use this instead of the name. Leave it empty to use the name.</span>
      </div>
      <div className="flex flex-col gap-1 text-xs text-text-muted">
        <label htmlFor={`${id}-email`}>Contact email</label>
        <input id={`${id}-email`} type="email" maxLength={254} value={contactEmail} aria-describedby={`${id}-email-hint`} onChange={(e) => setContactEmail(e.target.value)} className={`${INPUT_CLASS} min-h-11`} />
        <span id={`${id}-email-hint`}>Where Festie writes to you about your festivals.</span>
      </div>
      <div className="flex flex-col gap-1 text-xs text-text-muted">
        <label htmlFor={`${id}-website`}>Website</label>
        <input id={`${id}-website`} type="url" maxLength={2048} placeholder="https://" value={website} onChange={(e) => setWebsite(e.target.value)} className={`${INPUT_CLASS} min-h-11`} />
      </div>
      {changedElsewhere && (
        <p role="status" className="text-sm text-accent-amber md:col-span-2">
          Someone else changed this. Your edits are kept.{' '}
          <button type="button" onClick={applyServer} className="inline-flex min-h-11 items-center underline">
            Reload their version
          </button>
        </p>
      )}
      <div className="md:col-span-2">
        <button type="submit" disabled={busy || name.trim().length < 2} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-accent-aqua px-4 text-sm font-medium text-[var(--text-on-light-accent)] disabled:opacity-50">
          Save organization
        </button>
      </div>
    </form>
  );
}

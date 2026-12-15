import React, { useEffect, useId, useState } from 'react';
import Button from '../ui/Button';
import { useQueryClient } from '@tanstack/react-query';
import { updateManageOrganization, type ManageOrganizationDetail } from '@festie/shared/services/organizer';
import { useToast } from '../../lib/toastContext';
import { INPUT_CLASS } from '../admin/adminStyles';
import { adminKeys } from '../admin/adminQueries';

interface Props {
  organization: ManageOrganizationDetail;
  /** An owner of an organization that is not suspended may edit. Everyone else reads. */
  canEdit: boolean;
  /** Tells the page whether the form holds unsaved edits. */
  onDirtyChange?: (dirty: boolean) => void;
}

const validWebsite = (value: string) => {
  try {
    return /^https?:$/.test(new URL(value).protocol);
  } catch {
    return false;
  }
};

const orNull = (value: string) => (value.trim() === '' ? null : value.trim());

const FieldError = ({ id, text }: { id: string; text: string }) => (
  <span id={id} role="alert" className="text-text-danger">
    {text}
  </span>
);

/** The profile of the organization: name, the display name teammates and emails use, contact and website. */
export default function ManageOrgProfile({ organization, canEdit, onDirtyChange }: Props) {
  const queryClient = useQueryClient();
  const id = useId();
  const { toast, toastError } = useToast();
  const [name, setName] = useState(organization.name);
  const [displayName, setDisplayName] = useState(organization.displayName ?? '');
  const [contactEmail, setContactEmail] = useState(organization.contactEmail ?? '');
  const [website, setWebsite] = useState(organization.website ?? '');
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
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
  const dirty = formKey !== serverKey;
  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);
  // Native bubbles are not persistent and iOS Safari skips some, so the form checks itself (noValidate) and says what is wrong.
  const errors = {
    name: !nameLocked && name.trim().length < 2 ? 'Enter a name with at least 2 characters.' : '',
    displayName: displayName.trim() !== '' && displayName.trim().length < 2 ? 'Use at least 2 characters, or leave it empty.' : '',
    contactEmail: contactEmail.trim() !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.trim()) ? 'Enter an email address like name@example.com.' : '',
    website: website.trim() !== '' && !validWebsite(website.trim()) ? 'Enter a full web address starting with https://.' : '',
  };
  const hasErrors = Object.values(errors).some(Boolean);
  const shown = (field: keyof typeof errors) => (tried ? errors[field] : '');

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
    setTried(true);
    if (hasErrors) return;
    setBusy(true);
    try {
      await updateManageOrganization(organization.id, {
        // A locked name stays out of the save: support may have renamed it since this page loaded.
        ...(nameLocked ? {} : { name: name.trim() }),
        displayName: orNull(displayName),
        contactEmail: orNull(contactEmail),
        website: orNull(website),
      });
      // Show what was saved: the server keeps the trimmed text, so a padded draft would read as someone else's change.
      if (!nameLocked) setName(name.trim());
      setDisplayName(displayName.trim());
      setContactEmail(contactEmail.trim());
      setWebsite(website.trim());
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
    <form onSubmit={save} noValidate aria-label="Organization profile" className="grid grid-cols-1 gap-3 md:grid-cols-2">
      <div className="flex flex-col gap-1 text-xs text-text-muted">
        <label htmlFor={`${id}-name`}>
          Name <span aria-hidden="true">(required)</span>
        </label>
        <input id={`${id}-name`} required minLength={2} maxLength={80} value={name} disabled={nameLocked} aria-invalid={!!shown('name')} aria-describedby={[nameLocked && `${id}-name-hint`, shown('name') && `${id}-name-error`].filter(Boolean).join(' ') || undefined} onChange={(e) => setName(e.target.value)} className={`${INPUT_CLASS} min-h-11`} />
        {shown('name') && <FieldError id={`${id}-name-error`} text={shown('name')} />}
        {nameLocked && <span id={`${id}-name-hint`}>Verified organizations can only be renamed by Festie support.</span>}
      </div>
      <div className="flex flex-col gap-1 text-xs text-text-muted">
        <label htmlFor={`${id}-display`}>Display name</label>
        <input id={`${id}-display`} minLength={2} maxLength={80} value={displayName} aria-invalid={!!shown('displayName')} aria-describedby={`${id}-display-hint${shown('displayName') ? ` ${id}-display-error` : ''}`} onChange={(e) => setDisplayName(e.target.value)} className={`${INPUT_CLASS} min-h-11`} />
        {shown('displayName') && <FieldError id={`${id}-display-error`} text={shown('displayName')} />}
        <span id={`${id}-display-hint`}>Teammates and emails use this instead of the name. Leave it empty to use the name.</span>
      </div>
      <div className="flex flex-col gap-1 text-xs text-text-muted">
        <label htmlFor={`${id}-email`}>Contact email</label>
        <input id={`${id}-email`} type="email" maxLength={254} value={contactEmail} aria-invalid={!!shown('contactEmail')} aria-describedby={`${id}-email-hint${shown('contactEmail') ? ` ${id}-email-error` : ''}`} onChange={(e) => setContactEmail(e.target.value)} className={`${INPUT_CLASS} min-h-11`} />
        {shown('contactEmail') && <FieldError id={`${id}-email-error`} text={shown('contactEmail')} />}
        <span id={`${id}-email-hint`}>Where Festie writes to you about your festivals.</span>
      </div>
      <div className="flex flex-col gap-1 text-xs text-text-muted">
        <label htmlFor={`${id}-website`}>Website</label>
        <input id={`${id}-website`} type="url" maxLength={2048} placeholder="https://" value={website} aria-invalid={!!shown('website')} aria-describedby={shown('website') ? `${id}-website-error` : undefined} onChange={(e) => setWebsite(e.target.value)} className={`${INPUT_CLASS} min-h-11`} />
        {shown('website') && <FieldError id={`${id}-website-error`} text={shown('website')} />}
      </div>
      {changedElsewhere && (
        <p role="status" className="text-sm text-accent-amber md:col-span-2">
          Someone else changed this. Your edits are kept.{' '}
          <button type="button" onClick={applyServer} className="inline-flex min-h-11 items-center underline">
            Reload their version
          </button>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3 md:col-span-2">
        <Button size="sm" type="submit" isLoading={busy}>
          Save organization
        </Button>
        {dirty && <span className="text-xs text-text-muted">Unsaved changes</span>}
      </div>
    </form>
  );
}

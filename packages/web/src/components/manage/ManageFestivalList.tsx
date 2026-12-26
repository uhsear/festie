import React, { useState } from 'react';
import Button from '../ui/Button';
import type { UseQueryResult } from '@tanstack/react-query';
import { CalendarPlus, Plus } from 'lucide-react';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { ORGANIZER_COPY } from '@festie/shared/constants/organizerCopy';
import {
  canEditOrgFestival,
  organizerFestivalDates,
  organizerFestivalStatus,
  organizerPublicLink,
  type ManageFestival,
  type ManageOrganization,
} from '@festie/shared/services/organizer';
import { describeDeletedFestivals } from '@festie/shared/utils/festivalAdmin';
import { formatFestivalDateRange, localShortDate } from '@festie/shared/utils/format';
import { useToast } from '../../lib/toastContext';
import { cn } from '../../lib/utils';
import { INPUT_CLASS, PANEL_CLASS } from '../admin/adminStyles';
import EmptyState from '../ui/EmptyState';
import LoadingState from '../ui/LoadingState';
import FestivalLinkQRDialog from './FestivalLinkQRDialog';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';

interface Props {
  query: UseQueryResult<ManageFestival[]>;
  organizations: ManageOrganization[];
  onOpen: (festivalId: string) => void;
  onNew: () => void;
  onDelete: (festivalId: string) => void;
}

const CHIP_CLASS = {
  draft: 'bg-accent-amber/20 text-accent-amber',
  review: 'bg-accent-amber/20 text-accent-amber',
  changes: 'bg-accent-amber/20 text-accent-amber',
  live: 'bg-accent-aqua/20 text-accent-aqua',
} as const;

// Live first, then waiting for review, changes requested and drafts; the newest edit leads within a group.
const STATE_ORDER = { live: 0, review: 1, changes: 2, draft: 3 } as const;
const SEARCH_FROM = 8;

/** The status sentence that adds to the chip: none for a live festival (the link says it), only the date for a review. */
const statusLine = (state: keyof typeof STATE_ORDER, text: string) =>
  state === 'live' ? '' : state === 'review' ? text.replace(/^Waiting for review\.\s*/, '') : text;

/** The festivals of the member's organizations, grouped by organization when there is more than one (plan-v3 5.1 step 6). */
export default function ManageFestivalList({ query, organizations, onOpen, onNew, onDelete }: Props) {
  const { toast } = useToast();
  // Loaded on click: lineupImport pulls in papaparse, which the festival list does not need.
  const downloadSample = async () => {
    try {
      const [{ LINEUP_SAMPLE_CSV }, { downloadText }] = await Promise.all([
        import('@festie/shared/utils/lineupImport'),
        import('../admin/lineupImportShared'),
      ]);
      downloadText('festie-lineup-sample.csv', LINEUP_SAMPLE_CSV);
    } catch {
      toast('Download failed. Try again.', 'error');
    }
  };
  const canCreate = organizations.some((o) => o.role === 'owner' && o.status !== 'suspended');
  const canImport = organizations.some((o) => o.role !== 'viewer' && o.status !== 'suspended');
  const [search, setSearch] = useState('');
  const all = (query.data ?? []).filter((f) => !f.deleted);
  const needle = search.trim().toLowerCase();
  const festivals = all
    .filter((f) => !needle || `${f.name} ${f.location}`.toLowerCase().includes(needle))
    .map((f) => ({ f, state: organizerFestivalStatus(f).state }))
    .sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || (Date.parse(b.f.updatedAt) || 0) - (Date.parse(a.f.updatedAt) || 0))
    .map(({ f }) => f);
  const emptyDescription = canCreate
    ? 'Create a draft to get started. Only your team and Festie can see it.'
    : organizations.some((o) => o.role === 'owner')
      ? 'Creating festivals is paused while your access is paused.'
      : 'Your team has no festivals yet. An owner of your organization creates the first one.';
  const [qr, setQr] = useState<{ name: string; dates: string | null; link: string } | null>(null);

  const copy = async (link: string) => {
    try {
      await navigator.clipboard.writeText(link);
      toast('Link copied.', 'success');
    } catch {
      toast('Copy failed. Select the link and copy it.', 'error');
    }
  };

  const renderRow = (festival: ManageFestival, org: ManageOrganization | undefined) => {
    const status = organizerFestivalStatus(festival, window.location.origin);
    const link = status.state === 'live' ? organizerPublicLink(festival.slug, window.location.origin) : null;
    // Only an owner deletes, and only a draft (plan-v3 5.5).
    const canDelete = org?.role === 'owner' && org.status !== 'suspended' && !festival.published;
    const canEdit = canEditOrgFestival(org?.role) && org?.status !== 'suspended';
    return (
      <li key={festival.id} className={`${PANEL_CLASS} p-4 space-y-2`}>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onOpen(festival.id)}
            className="min-h-11 min-w-0 break-words text-left type-heading text-text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
          >
            {festival.name}
          </button>
          <span className={cn('px-2 py-0.5 rounded-full text-xs font-semibold', CHIP_CLASS[status.state])}>{status.chip}</span>
        </div>
        <p className="text-sm text-text-muted">{organizerFestivalDates(festival)}</p>
        {(festival.location || localShortDate(festival.updatedAt)) && (
          <p className="text-sm text-text-muted">
            {[festival.location, localShortDate(festival.updatedAt) && `Edited ${localShortDate(festival.updatedAt)}`].filter(Boolean).join(' · ')}
          </p>
        )}
        {statusLine(status.state, status.text) && <p className="text-sm text-text-secondary">{statusLine(status.state, status.text)}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onOpen(festival.id)}
            aria-label={canEdit ? ORGANIZER_COPY.editA11y(festival.name) : ORGANIZER_COPY.viewA11y(festival.name)}
          >
            {canEdit ? ORGANIZER_COPY.edit : ORGANIZER_COPY.view}
          </Button>
          {link && (
            <>
              <a href={link} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-sm text-accent-aqua underline break-all">
                {link}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
              <Button size="sm" variant="secondary" onClick={() => void copy(link)} aria-label={`Copy link to ${festival.name}`}>
                Copy link
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setQr({ name: festival.name, dates: formatFestivalDateRange(festival.startDate, festival.endDate), link })} aria-label={`Show QR code for ${festival.name}`}>
                QR code
              </Button>
            </>
          )}
          {canDelete && (
            <Button size="sm" variant="secondary" onClick={() => onDelete(festival.id)} aria-label={`Delete draft ${festival.name}`}>
              Delete draft
            </Button>
          )}
        </div>
      </li>
    );
  };

  const banners = organizations.map((org) => {
    if (org.status === 'pending') {
      return (
        <p key={org.id} role="status" className="rounded-xl border border-glass-border p-3 text-sm text-text-secondary">
          {organizations.length > 1 ? `${org.name}: ` : ''}Festie is checking your organization. You can build drafts now. Uploads and Submit unlock when we approve you.
        </p>
      );
    }
    if (org.status === 'suspended') {
      return (
        <p key={org.id} role="alert" className="rounded-xl border border-accent-amber p-3 text-sm text-accent-amber">
          {organizations.length > 1 ? `${org.name}: ` : ''}Your organization&apos;s access is paused. Your live festivals stay visible to attendees.{' '}
          <a href="mailto:support@festie.us" className="underline">
            Contact Festie
          </a>
        </p>
      );
    }
    return null;
  });

  let body: React.ReactNode;
  if (query.isPending) body = <LoadingState label="Loading festivals…" />;
  else if (query.isError) {
    body = (
      <EmptyState
        headingLevel={3}
        illustration="loadError"
        title="Couldn't load festivals"
        description={mapErrorToUserMessage(query.error, 'Check your connection, then try again.')}
        cta={{ label: RETRY_LABEL, onClick: () => void query.refetch() }}
      />
    );
  } else if (festivals.length === 0 && all.length > 0) {
    body = <p role="status" className="text-sm text-text-muted">No festival matches that search.</p>;
  } else if (festivals.length === 0) {
    const gone = describeDeletedFestivals(query.data);
    body = (
      <EmptyState
        headingLevel={3}
        icon={<CalendarPlus className="w-9 h-9" aria-hidden="true" />}
        title={gone?.title ?? 'No festivals yet'}
        description={gone?.message ?? emptyDescription}
      />
    );
  } else if (organizations.length > 1) {
    body = (
      <div className="space-y-6">
        {organizations.map((org) => {
          const ofOrg = (f: ManageFestival) => f.organizationId === org.id;
          const mine = festivals.filter(ofOrg);
          // A search can also leave the section empty; only an organization with nothing left says why.
          const gone = all.some(ofOrg) ? null : describeDeletedFestivals(query.data.filter(ofOrg));
          return (
            <section key={org.id} aria-label={org.name} className="space-y-3">
              <h3 className="type-label text-text-primary">{org.name}</h3>
              {mine.length === 0 ? (
                <p className="text-sm text-text-muted">{gone ? `${gone.title}. ${gone.message}` : 'No festivals yet.'}</p>
              ) : (
                <ul className="list-none space-y-3 p-0">{mine.map((f) => renderRow(f, org))}</ul>
              )}
            </section>
          );
        })}
      </div>
    );
  } else {
    body = <ul className="list-none space-y-3 p-0">{festivals.map((f) => renderRow(f, organizations[0]))}</ul>;
  }

  return (
    <div className="space-y-4">
      {banners}
      {canCreate && (
        <div className="flex justify-end">
          <Button
            size="sm"
            className="whitespace-nowrap"
            icon={<Plus className="w-4 h-4" aria-hidden="true" />}
            onClick={onNew}
          >
            New festival
          </Button>
        </div>
      )}
      {all.length > SEARCH_FROM && (
        <input aria-label="Search festivals" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search festivals" maxLength={100} className={INPUT_CLASS} />
      )}
      {body}
      {canImport && (
        <p className="text-sm text-text-muted">
          Starting a lineup?{' '}
          <button type="button" className="inline-flex min-h-11 items-center text-accent-aqua underline" onClick={downloadSample}>
            Download a sample import file
          </button>
          .
        </p>
      )}
      {qr && <FestivalLinkQRDialog open onOpenChange={(open) => !open && setQr(null)} festivalName={qr.name} dates={qr.dates} link={qr.link} />}
    </div>
  );
}

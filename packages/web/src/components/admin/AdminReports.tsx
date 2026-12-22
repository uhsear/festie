import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { Flag } from 'lucide-react';
import { MODERATION_COPY } from '@festie/shared/constants';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { fetchAdminReports, resolveAdminReport } from '@festie/shared/services/adminReports';
import { buildSetUrl } from '@festie/shared/utils';
import type { ReportReason, ReportStatus, SetReportReason, UserReport } from '@festie/shared/types';
import { useToast } from '../../lib/toastContext';
import { cn } from '../../lib/utils';
import Button from '../ui/Button';
import ConfirmDialog from '../ui/ConfirmDialog';
import EmptyState from '../ui/EmptyState';
import LoadingState from '../ui/LoadingState';
import { INPUT_CLASS } from './adminStyles';
import { useAdminSearch } from './useAdminSearch';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';

const REPORTS_KEY = ['admin', 'reports'] as const;

const FILTERS: { id: ReportStatus; label: string }[] = [
  { id: 'open', label: 'Open' },
  { id: 'actioned', label: 'Actioned' },
  { id: 'dismissed', label: 'Dismissed' },
];

const smallButton =
  'inline-flex items-center justify-center min-h-11 px-3 rounded-xl border border-glass-border text-sm text-text-primary hover:bg-bg-card transition-colors disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua';

interface RowProps {
  report: UserReport;
  busy: boolean;
  onResolve: (report: UserReport, status: 'actioned' | 'dismissed', note: string) => void;
  onOpenCrews: (report: UserReport) => void;
}

function ReportRow({ report, busy, onResolve, onOpenCrews }: RowProps) {
  const [note, setNote] = useState('');
  const noteId = `report-${report.id}-note`;
  const isSet = !!report.setId;
  const subject = isSet ? report.setLabel : report.reportedUsername;
  const reasonLabel = isSet
    ? MODERATION_COPY.setReasonLabels[report.reason as SetReportReason]
    : MODERATION_COPY.reasonLabels[report.reason as ReportReason];
  return (
    <li className="rounded-xl border border-glass-border p-3 space-y-2">
      <p id={`report-${report.id}-title`} tabIndex={-1} className="font-semibold text-text-primary break-words">
        {reasonLabel ?? report.reason}
      </p>
      <p className="text-sm text-text-secondary break-words">
        {isSet
          ? `Set: ${report.setLabel} · By: ${report.reporterUsername}`
          : `Reported: ${report.reportedUsername} · By: ${report.reporterUsername} · Crew: ${report.crewName}`}
      </p>
      <p className="text-xs text-text-muted">{new Date(report.createdAt).toLocaleString()}</p>
      {report.details && <p className="text-sm text-text-primary whitespace-pre-wrap break-words">{report.details}</p>}
      {report.status !== 'open' && (
        <p className="text-sm text-text-secondary break-words">
          {report.status === 'actioned' ? 'Actioned' : 'Dismissed'}
          {report.resolvedAt ? ` on ${new Date(report.resolvedAt).toLocaleString()}` : ''}
          {report.resolutionNote ? ` · ${report.resolutionNote}` : ''}
        </p>
      )}
      {report.status === 'open' && (
        <div className="space-y-1">
          <label htmlFor={noteId} className="text-xs text-text-muted">
            Resolution note (optional)
          </label>
          <input
            id={noteId}
            className={INPUT_CLASS}
            value={note}
            maxLength={500}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {report.status === 'open' && (
          <>
            <button
              type="button"
              className={smallButton}
              disabled={busy}
              onClick={() => onResolve(report, 'actioned', note)}
              aria-label={`Mark report about ${subject} as actioned`}
            >
              Mark as actioned
            </button>
            <button
              type="button"
              className={smallButton}
              disabled={busy}
              onClick={() => onResolve(report, 'dismissed', note)}
              aria-label={`Dismiss report about ${subject}`}
            >
              Dismiss
            </button>
          </>
        )}
        {report.setId ? (
          <a className={smallButton} href={buildSetUrl(report.setId)} target="_blank" rel="noopener noreferrer">
            {MODERATION_COPY.openSet}
          </a>
        ) : (
          <button type="button" className={smallButton} onClick={() => onOpenCrews(report)}>
            Open Crews to remove a member
          </button>
        )}
      </div>
    </li>
  );
}

/** Admin, web only: the open member reports. Report text is user input and renders as text only. */
export default function AdminReports() {
  const queryClient = useQueryClient();
  const { toast, toastError } = useToast();
  const [, setAdminSearch] = useAdminSearch();
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<ReportStatus>('open');
  const [pending, setPending] = useState<{ report: UserReport; status: 'actioned' | 'dismissed'; note: string } | null>(
    null,
  );
  const reports = useInfiniteQuery({
    queryKey: [...REPORTS_KEY, filter],
    queryFn: ({ pageParam }) => fetchAdminReports(filter, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const items = reports.data?.pages.flatMap((p) => p.items) ?? [];

  // A resolved row unmounts and takes focus with it. Once the refetch drops it and the dialog has closed,
  // focus the next report (or the heading). The timeout runs after the dialog's own return-focus step.
  const focusPlan = useRef<{ resolvedId: string; nextId: string | null } | null>(null);
  useEffect(() => {
    const plan = focusPlan.current;
    if (!plan || reports.isFetching || pending) return;
    setTimeout(() => {
      if (focusPlan.current !== plan) return;
      focusPlan.current = null;
      if (items.some((r) => r.id === plan.resolvedId)) return;
      document.getElementById(plan.nextId ? `report-${plan.nextId}-title` : 'reports-heading')?.focus();
    }, 0);
  });

  const resolve = async (report: UserReport, status: 'actioned' | 'dismissed', note: string) => {
    setBusy(true);
    const at = items.findIndex((r) => r.id === report.id);
    const neighbour = items[at + 1] ?? items[at - 1];
    focusPlan.current = { resolvedId: report.id, nextId: neighbour?.id ?? null };
    try {
      await resolveAdminReport(report.id, status, note.trim() || undefined);
      toast(status === 'actioned' ? 'Report marked actioned.' : 'Report dismissed.', 'success');
    } catch (err) {
      toastError(err, mapErrorToUserMessage(err, "Couldn't resolve the report. Try again."));
    } finally {
      // Refetch on failure too: a 409 means another admin closed the report, so the row is stale.
      await queryClient.invalidateQueries({ queryKey: REPORTS_KEY });
      setBusy(false);
      setPending(null);
    }
  };

  let body;
  if (reports.isPending) {
    body = <LoadingState label="Loading reports…" />;
  } else if (reports.isError && items.length === 0) {
    body = (
      <EmptyState
        icon={<Flag className="h-9 w-9" aria-hidden="true" />}
        title="Couldn't load reports"
        description={mapErrorToUserMessage(reports.error, 'Check your connection and try again.')}
        cta={{ label: RETRY_LABEL, onClick: () => void reports.refetch() }}
      />
    );
  } else if (items.length === 0) {
    body = <EmptyState icon={<Flag className="h-9 w-9" aria-hidden="true" />} title={`No ${filter} reports.`} />;
  } else {
    body = (
      <ul className="list-none p-0 space-y-3">
        {items.map((report) => (
          <ReportRow
            key={report.id}
            report={report}
            busy={busy}
            onResolve={(r, status, note) => setPending({ report: r, status, note })}
            onOpenCrews={(r) => setAdminSearch({ tab: 'crews', ...(r.crewName && { q: r.crewName }) })}
          />
        ))}
      </ul>
    );
  }

  return (
    <section className="space-y-4">
      <h2 id="reports-heading" tabIndex={-1} className="sr-only">
        Member reports
      </h2>
      <div role="group" aria-label="Report status" className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            className={cn(smallButton, filter === f.id && 'bg-accent-aqua/20 text-accent-aqua hover:bg-accent-aqua/20')}
            onClick={() => setFilter(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>
      {reports.isError && items.length > 0 && (
        <p role="alert" className="text-sm text-[var(--color-text-danger)]">
          {mapErrorToUserMessage(reports.error, "Couldn't load more reports. Try again.")} The reports below are still loaded.
        </p>
      )}
      {body}
      {reports.hasNextPage && (
        <Button
          variant="secondary"
          className="min-h-11"
          isLoading={reports.isFetchingNextPage}
          onClick={() => void reports.fetchNextPage()}
        >
          Load more
        </Button>
      )}
      {/* Resolving closes the report for every admin, so it is confirmed first. */}
      <ConfirmDialog
        open={!!pending}
        onOpenChange={(open) => {
          if (!open && !busy) setPending(null);
        }}
        title={pending?.status === 'actioned' ? 'Mark as actioned?' : 'Dismiss this report?'}
        description={
          pending
            ? `This closes the report about ${pending.report.setId ? pending.report.setLabel : pending.report.reportedUsername} as ${pending.status}. It can't be reopened.`
            : ''
        }
        confirmLabel={pending?.status === 'actioned' ? 'Mark actioned' : 'Dismiss'}
        destructive
        busy={busy}
        onConfirm={() => (pending ? resolve(pending.report, pending.status, pending.note) : undefined)}
      />
    </section>
  );
}

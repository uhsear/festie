import { useState } from 'react';
import { MODERATION_COPY, SUPPORT_EMAIL } from '@festie/shared/constants';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { reportUser } from '@festie/shared/services/moderation';
import { REPORT_DETAILS_MAX, REPORT_REASONS, type ReportReason } from '@festie/shared/types';
import { useToast } from '../../lib/toastContext';
import { inputBase } from '../../lib/styles';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  crewId: string;
  userId: string;
  displayName: string;
}

/** Report a crew member. Online only: a failed send shows an error and keeps the form for another try. */
export default function ReportMemberDialog({ open, onOpenChange, crewId, userId, displayName }: Props) {
  const { toast, toastError } = useToast();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason || busy) return;
    setBusy(true);
    try {
      await reportUser({ reportedUserId: userId, crewId, reason, details });
      toast(MODERATION_COPY.reportSent, 'success');
      setReason(null);
      setDetails('');
      onOpenChange(false);
    } catch (err) {
      toastError(err, mapErrorToUserMessage(err, MODERATION_COPY.reportFailed));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={MODERATION_COPY.reportTitle}
      description={displayName}
      closeDisabled={busy}
    >
      <form onSubmit={submit} className="space-y-4">
        <fieldset className="space-y-1">
          <legend className="text-sm font-semibold text-text-primary mb-1">{MODERATION_COPY.reasonLegend}</legend>
          {REPORT_REASONS.map((r) => (
            <label key={r} className="flex items-center gap-3 min-h-11 text-sm text-text-primary cursor-pointer">
              <input
                type="radio"
                name="report-reason"
                value={r}
                checked={reason === r}
                onChange={() => setReason(r)}
                className="h-5 w-5"
              />
              {MODERATION_COPY.reasonLabels[r]}
            </label>
          ))}
        </fieldset>
        <div className="space-y-1">
          <label htmlFor="report-details" className="text-sm font-semibold text-text-primary">
            {MODERATION_COPY.detailsLabel}
          </label>
          <textarea
            id="report-details"
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            maxLength={REPORT_DETAILS_MAX}
            rows={4}
            placeholder={MODERATION_COPY.detailsPlaceholder}
            className={inputBase}
          />
        </div>
        <a
          href={`mailto:${SUPPORT_EMAIL}`}
          className="block text-sm text-text-secondary underline focus-visible:outline-2 focus-visible:outline-accent-aqua"
        >
          {MODERATION_COPY.contactLine}
        </a>
        <Button type="submit" className="w-full min-h-11" disabled={!reason || busy} isLoading={busy}>
          {MODERATION_COPY.submitReport}
        </Button>
      </form>
    </Dialog>
  );
}

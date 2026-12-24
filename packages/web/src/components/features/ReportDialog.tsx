import { useState } from 'react';
import { MODERATION_COPY, SUPPORT_EMAIL } from '@festie/shared/constants';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { REPORT_DETAILS_MAX } from '@festie/shared/types';
import { useToast } from '../../lib/toastContext';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';
import Radio from '../ui/Radio';
import Textarea from '../ui/Textarea';

interface Props<R extends string> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  legend: string;
  reasons: readonly R[];
  labels: Record<R, string>;
  detailsPlaceholder: string;
  /** Prefix of the radio group name and the details field id. */
  idPrefix: string;
  onSubmit: (reason: R, details: string) => Promise<unknown>;
}

/** The form behind ReportMemberDialog and ReportSetDialog. A failed send shows an error and keeps the form. */
export default function ReportDialog<R extends string>({
  open,
  onOpenChange,
  title,
  description,
  legend,
  reasons,
  labels,
  detailsPlaceholder,
  idPrefix,
  onSubmit,
}: Props<R>) {
  const { toast, toastError } = useToast();
  const [reason, setReason] = useState<R | null>(null);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason || busy) return;
    setBusy(true);
    try {
      await onSubmit(reason, details);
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
    <Dialog open={open} onOpenChange={onOpenChange} title={title} description={description} closeDisabled={busy}>
      <form onSubmit={submit} className="space-y-4">
        <fieldset className="space-y-1">
          <legend className="text-sm font-semibold text-text-primary mb-1">{legend}</legend>
          {reasons.map((r) => (
            <Radio
              key={r}
              name={`${idPrefix}-reason`}
              value={r}
              checked={reason === r}
              onChange={() => setReason(r)}
              label={labels[r]}
            />
          ))}
        </fieldset>
        <div className="space-y-1">
          <label htmlFor={`${idPrefix}-details`} className="text-sm font-semibold text-text-primary">
            {MODERATION_COPY.detailsLabel}
          </label>
          <Textarea
            id={`${idPrefix}-details`}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            maxLength={REPORT_DETAILS_MAX}
            rows={4}
            placeholder={detailsPlaceholder}
            className="min-h-11"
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

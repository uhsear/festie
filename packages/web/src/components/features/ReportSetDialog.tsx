import { MODERATION_COPY } from '@festie/shared/constants';
import { reportSet } from '@festie/shared/services/moderation';
import { SET_REPORT_REASONS } from '@festie/shared/types';
import ReportDialog from './ReportDialog';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  festivalId: string;
  setId: string;
  setName: string;
}

/** Report a wrong time, stage or cancelled set. Online only: a failed send shows an error and keeps the form. */
export default function ReportSetDialog({ open, onOpenChange, festivalId, setId, setName }: Props) {
  return (
    <ReportDialog
      open={open}
      onOpenChange={onOpenChange}
      title={MODERATION_COPY.reportSetTitle}
      description={setName}
      legend={MODERATION_COPY.setReasonLegend}
      reasons={SET_REPORT_REASONS}
      labels={MODERATION_COPY.setReasonLabels}
      detailsPlaceholder={MODERATION_COPY.setDetailsPlaceholder}
      idPrefix="report-set"
      onSubmit={(reason, details) => reportSet({ festivalId, setId, reason, details })}
    />
  );
}

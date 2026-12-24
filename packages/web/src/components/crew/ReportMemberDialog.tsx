import { MODERATION_COPY } from '@festie/shared/constants';
import { reportUser } from '@festie/shared/services/moderation';
import { REPORT_REASONS } from '@festie/shared/types';
import ReportDialog from '../features/ReportDialog';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  crewId: string;
  userId: string;
  displayName: string;
}

/** Report a crew member. Online only: a failed send shows an error and keeps the form for another try. */
export default function ReportMemberDialog({ open, onOpenChange, crewId, userId, displayName }: Props) {
  return (
    <ReportDialog
      open={open}
      onOpenChange={onOpenChange}
      title={MODERATION_COPY.reportTitle}
      description={displayName}
      legend={MODERATION_COPY.reasonLegend}
      reasons={REPORT_REASONS}
      labels={MODERATION_COPY.reasonLabels}
      detailsPlaceholder={MODERATION_COPY.detailsPlaceholder}
      idPrefix="report"
      onSubmit={(reason, details) => reportUser({ reportedUserId: userId, crewId, reason, details })}
    />
  );
}

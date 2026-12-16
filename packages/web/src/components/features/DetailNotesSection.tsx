import { useFestivalReadOnly, type NoteSaveStatus } from '@festie/shared/hooks';
import { NOTE_MAX_LENGTH, QUEUED_WRITE_MESSAGE } from '@festie/shared/utils';
import { SET_SHEET_COPY } from '@festie/shared/constants';
import { cn } from '../../lib/utils';
import Textarea from '../ui/Textarea';
import SectionLabel from './SectionLabel';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';

/** An archived festival's notes read as inert: the disabled token pair and no focus glow. */
export const READ_ONLY_FIELD = 'bg-bg-disabled text-text-disabled focus-visible:outline-0';

interface Props {
  crewNote: string;
  onCrewChange: (value: string) => void;
  crewStatus?: NoteSaveStatus;
  onRetryCrew?: () => void;
}

export function NoteStatusLine({ status, onRetry }: { status: NoteSaveStatus; onRetry?: () => void }) {
  const failed = status === 'failed';
  return (
    <div role="status" aria-live="polite" className={failed ? 'text-xs mt-1 text-accent-amber' : 'text-xs mt-1 text-text-muted'}>
      {status === 'saving' && 'Saving…'}
      {status === 'saved' && 'Saved'}
      {status === 'queued' && QUEUED_WRITE_MESSAGE}
      {failed && (
        <>
          Not saved.{' '}
          <button
            type="button"
            className="inline-flex items-center min-h-[44px] -my-3 px-2 underline cursor-pointer focus-visible:outline-2 focus-visible:outline-accent-aqua"
            onClick={onRetry}
          >
            {RETRY_LABEL}
          </button>
        </>
      )}
    </div>
  );
}

export default function DetailNotesSection({ crewNote, onCrewChange, crewStatus = 'idle', onRetryCrew }: Props) {
  const readOnly = useFestivalReadOnly();
  return (
    <div>
      <SectionLabel as="h2" id="crew-notes-label">
        Crew note (your crew sees this)
      </SectionLabel>
      <Textarea
        placeholder={readOnly ? undefined : 'Share a note with your crew…'}
        aria-labelledby="crew-notes-label"
        aria-describedby={readOnly ? 'crew-notes-readonly' : undefined}
        className={cn('min-h-[80px] resize-y', readOnly && READ_ONLY_FIELD)}
        value={crewNote}
        maxLength={NOTE_MAX_LENGTH}
        readOnly={readOnly}
        onChange={(e) => onCrewChange(e.target.value)}
      />
      {readOnly && <span id="crew-notes-readonly" className="sr-only">{SET_SHEET_COPY.readOnlyNote}</span>}
      <NoteStatusLine status={crewStatus} onRetry={onRetryCrew} />
    </div>
  );
}

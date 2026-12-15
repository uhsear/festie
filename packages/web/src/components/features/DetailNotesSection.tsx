import { useFestivalReadOnly, type NoteSaveStatus } from '@festie/shared/hooks';
import { NOTE_MAX_LENGTH, QUEUED_WRITE_MESSAGE } from '@festie/shared/utils';
import SectionLabel from './SectionLabel';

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
            Retry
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
      <SectionLabel as="h2" id="crew-notes-label" className="text-accent-aqua">
        Crew note (your crew sees this)
      </SectionLabel>
      <textarea
        placeholder="Share a note with your crew…"
        aria-labelledby="crew-notes-label"
        className="w-full min-h-[80px] resize-y text-sm p-3 rounded-sm bg-bg-input border border-border-input text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
        value={crewNote}
        maxLength={NOTE_MAX_LENGTH}
        readOnly={readOnly}
        onChange={(e) => onCrewChange(e.target.value)}
      />
      <NoteStatusLine status={crewStatus} onRetry={onRetryCrew} />
    </div>
  );
}

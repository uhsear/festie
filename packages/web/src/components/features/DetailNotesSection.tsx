import type { NoteSaveStatus } from '@festie/shared/hooks';
import { QUEUED_WRITE_MESSAGE } from '@festie/shared/utils';
import { SET_SHEET_COPY } from '@festie/shared/constants';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';

/** An archived festival's notes read as inert: the disabled token pair and no focus glow. */
export const READ_ONLY_FIELD = 'bg-bg-disabled text-text-disabled focus-visible:outline-0';

export function NoteStatusLine({ status, onRetry }: { status: NoteSaveStatus; onRetry?: () => void }) {
  const failed = status === 'failed';
  return (
    <div role="status" aria-live="polite" className={failed || status === 'tooLong' ? 'text-xs mt-1 text-text-danger' : 'text-xs mt-1 text-text-muted'}>
      {status === 'saving' && 'Saving…'}
      {status === 'saved' && 'Saved'}
      {status === 'queued' && QUEUED_WRITE_MESSAGE}
      {status === 'joined' && SET_SHEET_COPY.status.noteJoined}
      {status === 'tooLong' && SET_SHEET_COPY.status.noteTooLong}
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

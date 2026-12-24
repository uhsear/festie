import { useId, useState } from 'react';
import { Bell, StickyNote } from 'lucide-react';
import { useFestivalReadOnly, type NoteSaveStatus } from '@festie/shared/hooks';
import { NOTE_MAX_LENGTH, reminderNoteSummary } from '@festie/shared/utils';
import { SET_SHEET_COPY } from '@festie/shared/constants';
import Button from '../ui/Button';
import DetailReminderPicker from './DetailReminderPicker';
import { cn } from '../../lib/utils';
import Textarea from '../ui/Textarea';
import { NoteStatusLine, READ_ONLY_FIELD } from './DetailNotesSection';
import SectionLabel from './SectionLabel';

interface Props {
  myReminder: number | undefined;
  /** True when `myReminder` is the must-see default, not an explicit choice. */
  reminderIsDefault?: boolean;
  reminderBusy: number | null | 'clear';
  onReminderClick: (minutes: number | null) => Promise<void>;
  canRemind: boolean;
  /** Set start (epoch ms), for the reminder chips. */
  startMs?: number;
  personalNote: string;
  onPersonalChange: (value: string) => void;
  personalStatus?: NoteSaveStatus;
  onRetryPersonal?: () => void;
  /** Called when the panel opens or the note gains focus, so a half-height sheet can grow. */
  onExpand?: () => void;
}

export default function DetailReminderNotePanel({
  myReminder,
  reminderIsDefault,
  reminderBusy,
  onReminderClick,
  canRemind,
  startMs,
  personalNote,
  onPersonalChange,
  personalStatus = 'idle',
  onRetryPersonal,
  onExpand,
}: Props) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const readOnly = useFestivalReadOnly();
  // Nothing can be written after the festival, so only an existing note is worth showing.
  if (readOnly && !personalNote) return null;
  // Built once: a read-only sheet shows it directly, a live one behind the expander.
  const note = (
    <div>
      <SectionLabel as="label" htmlFor={`${panelId}-note`} className="block">
        Your note
      </SectionLabel>
      <Textarea
        id={`${panelId}-note`}
        placeholder={readOnly ? undefined : 'Private note, e.g. "meet at the rail"'}
        aria-describedby={readOnly ? `${panelId}-note-readonly` : undefined}
        className={cn('min-h-[80px] resize-y', readOnly && READ_ONLY_FIELD)}
        value={personalNote}
        maxLength={NOTE_MAX_LENGTH}
        readOnly={readOnly}
        onFocus={onExpand}
        onChange={(e) => onPersonalChange(e.target.value)}
      />
      {readOnly && <span id={`${panelId}-note-readonly`} className="sr-only">{SET_SHEET_COPY.readOnlyNote}</span>}
      <NoteStatusLine status={personalStatus} onRetry={onRetryPersonal} />
    </div>
  );
  if (readOnly) return note;
  return (
    <div>
      <Button
        variant="secondary"
        type="button"
        fullWidth
        aria-expanded={open}
        aria-controls={panelId}
        // A set that cannot be reminded about any more (ended) offers only a note, and a bell would promise a reminder.
        icon={canRemind ? <Bell className="w-4 h-4" aria-hidden="true" /> : <StickyNote className="w-4 h-4" aria-hidden="true" />}
        onClick={() => {
          if (!open) onExpand?.();
          setOpen((o) => !o);
        }}
      >
        {reminderNoteSummary(myReminder, !!personalNote, canRemind)}
      </Button>
      {open && (
        <div id={panelId} className="mt-3 flex flex-col gap-4">
          {canRemind && (
            <DetailReminderPicker
              myReminder={myReminder}
              reminderIsDefault={reminderIsDefault}
              reminderBusy={reminderBusy}
              onReminderClick={onReminderClick}
              startMs={startMs}
            />
          )}
          {note}
        </div>
      )}
    </div>
  );
}

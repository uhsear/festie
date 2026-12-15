import { useId, useState } from 'react';
import { Bell, StickyNote } from 'lucide-react';
import { useFestivalReadOnly, type NoteSaveStatus } from '@festie/shared/hooks';
import { NOTE_MAX_LENGTH, reminderNoteSummary } from '@festie/shared/utils';
import Button from '../ui/Button';
import DetailReminderPicker from './DetailReminderPicker';
import { NoteStatusLine } from './DetailNotesSection';

interface Props {
  myReminder: number | undefined;
  /** True when `myReminder` is the must-see default, not an explicit choice. */
  reminderIsDefault?: boolean;
  reminderBusy: number | null | 'clear';
  onReminderClick: (minutes: number | null) => Promise<void>;
  canRemind: boolean;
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
  personalNote,
  onPersonalChange,
  personalStatus = 'idle',
  onRetryPersonal,
  onExpand,
}: Props) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const readOnly = useFestivalReadOnly();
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
            />
          )}
          <div>
            <label
              htmlFor={`${panelId}-note`}
              className="block text-xs font-bold text-text-secondary mb-2.5 uppercase tracking-[1px]"
            >
              Your note
            </label>
            <textarea
              id={`${panelId}-note`}
              placeholder='Private note, e.g. "meet at the rail"'
              className="w-full min-h-[80px] resize-y text-sm p-3 rounded-sm bg-bg-input border border-border-input text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
              value={personalNote}
              maxLength={NOTE_MAX_LENGTH}
              readOnly={readOnly}
              onFocus={onExpand}
              onChange={(e) => onPersonalChange(e.target.value)}
            />
            <NoteStatusLine status={personalStatus} onRetry={onRetryPersonal} />
          </div>
        </div>
      )}
    </div>
  );
}

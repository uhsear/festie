import React, { useMemo, useState } from 'react';
import {
  useFestivalStore,
  useCrewStore,
  useFestival,
  artistDisplayName,
  formatTime,
  getSetTimeBounds,
  resolveFestivalTimeZone,
  pollClosesAt,
  buildPollSlots,
  questionAfterSlotChange,
  scheduleSlotsEmptyReason,
  type PollEndChoice,
  type PollSetRef,
} from '@festie/shared';
import { useToast } from '../../lib/toastContext';
import Button from '../ui/Button';
import Input from '../ui/Input';
import IconButton from '../ui/IconButton';
import PollEndPicker from './PollEndPicker';
import { CalendarClock, X } from 'lucide-react';

interface Props {
  crewId: string;
  /** False when the open festival is not this crew's: the store lineup belongs to another festival. */
  festivalIsCurrent: boolean;
  onCreated: () => void;
  onCancel: () => void;
}

const REMINDER_LEAD_MINUTES = 15;
const MAX_OPTIONS = 4;

/**
 * Schedule-aware poll composer (M2). BEFORE-planning helper: the crew picks a
 * timeslot from the lineup and the sets clashing in that slot become poll
 * options ("which set at 9pm?"). The option→set linkage (`createPoll`'s
 * `setRefs`) is stored on the server, so when anyone closes the poll the server
 * turns the winning set into a shared meeting point; the closer's device seeds
 * the reminder.
 *
 * Offline-degraded by design: the lineup is read from the persisted festival
 * cache and `createPoll` is offline-create-eligible (queues + reconciles), so
 * this composes fine on dead signal — it's just primarily a pre-festival tool.
 */
export default function SchedulePollComposer({ crewId, festivalIsCurrent, onCreated, onCancel }: Props) {
  const { toast, toastError } = useToast();
  const sets = useFestivalStore((s) => s.sets);
  const days = useFestivalStore((s) => s.days);
  const timeZone = useFestivalStore((s) => resolveFestivalTimeZone(s.currentFestival));
  const { getStageName } = useFestival();
  const createPoll = useCrewStore((s) => s.createPoll);

  // Group the lineup into start-time slots (a "9pm clash" = every set starting
  // at 21:00 that day). Sorted by day then time so the picker reads in order.
  const slots = useMemo(() => buildPollSlots(sets), [sets]);

  const [slotKey, setSlotKey] = useState('');
  const [question, setQuestion] = useState('');
  // The last question we generated, so a slot change can replace it without clobbering the user's own text.
  const [autoQuestion, setAutoQuestion] = useState<string | null>(null);
  const [multiAnswer, setMultiAnswer] = useState(false);
  // Index-aligned with the selected slot's sets: which sets are included.
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [endChoice, setEndChoice] = useState<PollEndChoice>('none');

  const selectedSlot = useMemo(
    () => slots.find((s) => `${s.dayIndex}|${s.startTime}` === slotKey) ?? null,
    [slots, slotKey],
  );

  const dayLabel = (dayIndex: number) => days[dayIndex]?.label || days[dayIndex]?.date || `Day ${dayIndex + 1}`;

  function selectSlot(key: string) {
    setSlotKey(key);
    const slot = slots.find((s) => `${s.dayIndex}|${s.startTime}` === key);
    if (!slot) {
      setPicked({});
      setQuestion('');
      setAutoQuestion(null);
      return;
    }
    // Default: include the first MAX_OPTIONS sets, prefill a friendly question.
    const next: Record<string, boolean> = {};
    slot.sets.forEach((set, i) => {
      next[set.id] = i < MAX_OPTIONS;
    });
    setPicked(next);
    const nextQuestion = questionAfterSlotChange(question, autoQuestion, slot.startTime);
    if (nextQuestion !== question) setAutoQuestion(nextQuestion);
    setQuestion(nextQuestion);
  }

  const chosenSets = useMemo(
    () => (selectedSlot ? selectedSlot.sets.filter((s) => picked[s.id]) : []),
    [selectedSlot, picked],
  );

  function toggle(setId: string) {
    setPicked((prev) => {
      const wouldSelect = !prev[setId];
      const count = Object.values(prev).filter(Boolean).length;
      if (wouldSelect && count >= MAX_OPTIONS) return prev; // cap at 4 options
      return { ...prev, [setId]: wouldSelect };
    });
  }

  const atMaxOptions = chosenSets.length >= MAX_OPTIONS;
  const canCreate = !!question.trim() && chosenSets.length >= 2 && chosenSets.length <= MAX_OPTIONS;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!festivalIsCurrent || !canCreate || busy) return;
    setBusy(true);
    try {
      const options = chosenSets.map((set) => artistDisplayName(set));
      const setRefs: (PollSetRef | null)[] = chosenSets.map((set) => {
        const bounds = getSetTimeBounds(set, days, timeZone);
        return {
          setId: set.id,
          label: artistDisplayName(set),
          stageReference: getStageName(set.stageId) ?? set.stageName ?? null,
          meetAt: bounds ? new Date(bounds.startMs).toISOString() : null,
        };
      });
      const metAt = setRefs.flatMap((r) => (r?.meetAt ? [Date.parse(r.meetAt)] : []));
      const closesAt = pollClosesAt(endChoice, Date.now(), metAt.length ? Math.min(...metAt) : null);
      await createPoll(crewId, { question: question.trim(), options, closesAt, multiAnswer }, setRefs);
      toast('Schedule poll created', 'success');
      onCreated();
    } catch (err) {
      toastError(err, "Couldn't create poll. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!festivalIsCurrent || slots.length === 0) {
    return (
      <div className="p-3 rounded-xl bg-bg-card border border-border space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-text-primary flex items-center gap-2">
            <CalendarClock className="w-4 h-4" aria-hidden="true" /> Schedule poll
          </h3>
          <IconButton label="Cancel" icon={<X className="w-5 h-5" />} onClick={onCancel} />
        </div>
        <p className="text-sm text-text-muted">
          {scheduleSlotsEmptyReason(festivalIsCurrent, sets.length)}
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="p-3 rounded-xl bg-bg-card border border-border space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-text-primary flex items-center gap-2">
          <CalendarClock className="w-4 h-4" aria-hidden="true" /> Schedule poll
        </h3>
        <IconButton label="Cancel" icon={<X className="w-5 h-5" />} onClick={onCancel} />
      </div>

      <div>
        <label htmlFor="slot-picker" className="block text-sm font-medium text-text-primary mb-2">
          Timeslot
        </label>
        <select
          id="slot-picker"
          value={slotKey}
          onChange={(e) => selectSlot(e.target.value)}
          className="w-full min-h-11 rounded-xl bg-bg-input border border-border-input px-3 text-text-primary"
        >
          <option value="">Pick a timeslot…</option>
          {slots.map((slot) => {
            const key = `${slot.dayIndex}|${slot.startTime}`;
            return (
              <option key={key} value={key}>
                {dayLabel(slot.dayIndex)} · {formatTime(slot.startTime)} — {slot.sets.length} sets
              </option>
            );
          })}
        </select>
      </div>

      {selectedSlot && (
        <>
          <Input
            label="Question"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Which set should we catch?"
            required
          />
          <fieldset>
            <legend className="block text-sm font-medium text-text-primary mb-2">Options (pick 2–{MAX_OPTIONS})</legend>
            <div className="space-y-2">
              {selectedSlot.sets.map((set) => {
                const checked = !!picked[set.id];
                const blocked = !checked && atMaxOptions;
                const stage = getStageName(set.stageId) ?? set.stageName;
                return (
                  <label
                    key={set.id}
                    className={`flex items-center gap-2 p-2 rounded-xl border border-border min-h-11 ${blocked ? 'opacity-60' : 'cursor-pointer'}`}
                  >
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-accent-aqua"
                      checked={checked}
                      disabled={blocked}
                      onChange={() => toggle(set.id)}
                      aria-label={`Include ${artistDisplayName(set)}`}
                      aria-describedby={blocked ? 'schedule-poll-cap-note' : undefined}
                    />
                    <span className="flex-1 min-w-0 text-text-primary text-sm line-clamp-2 break-words">{artistDisplayName(set)}</span>
                    {stage && <span className="text-xs text-text-muted truncate">{stage}</span>}
                  </label>
                );
              })}
            </div>
            {atMaxOptions && (
              <p id="schedule-poll-cap-note" className="mt-1 text-xs text-text-muted">
                Up to {MAX_OPTIONS} options. Uncheck one to add another.
              </p>
            )}
          </fieldset>
          <PollEndPicker labelId="schedule-poll-ends-label" value={endChoice} onChange={setEndChoice} />
          <label className="flex items-center gap-2 min-h-11 text-sm text-text-primary cursor-pointer">
            <input
              type="checkbox"
              className="h-4 w-4 accent-accent-aqua"
              checked={multiAnswer}
              onChange={(e) => setMultiAnswer(e.target.checked)}
            />
            Allow more than one answer
          </label>
          <Button type="submit" variant="primary" isLoading={busy} disabled={!canCreate} className="w-full min-h-11">
            Create schedule poll
          </Button>
          <p className="text-xs text-text-muted">
            When the poll closes, the winning set becomes a meeting point for the whole crew. Whoever closes it gets a
            reminder {REMINDER_LEAD_MINUTES} min before.
          </p>
        </>
      )}
    </form>
  );
}

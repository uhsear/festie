import React, { useEffect, useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  fetchCrewPolls,
  createCrewPoll,
  voteCrewPoll,
  useCrewStore,
  useFestivalStore,
  useFestivalDataStore,
  writeOutcomeOf,
  writeOutcomeMessage,
  openPollState,
  crewCopy,
  splitPolls,
  nextVoteIndexes,
  tallyPoll,
  POLL_END_CHOICES,
  pollClosesAt,
  meetWherePollOptions,
  resolveFestivalTimeZone,
  type CrewPoll,
  type CrewMeetingPoint,
  type PollEndChoice,
} from '@festie/shared';
import { useToast } from '../../lib/toastContext';
import { useRevealForm } from '../../hooks/useRevealForm';
import { useHaptics } from '../../hooks/useHaptics';
import Button from '../ui/Button';
import Input from '../ui/Input';
import Checkbox from '../ui/Checkbox';
import EmptyState from '../ui/EmptyState';
import StaleNote from './StaleNote';
import Skeleton, { SkeletonGroup } from '../ui/Skeleton';
import { loadErrorMessage } from './loadErrorMessage';
import IconButton from '../ui/IconButton';
import ConfirmDialog from '../ui/ConfirmDialog';
import PollItem from './PollItem';
import SchedulePollComposer from './SchedulePollComposer';
import PollEndPicker from './PollEndPicker';
import { CalendarClock, MapPin, Plus, X } from 'lucide-react';
import { dropInFlightRow, insertInFlightRow, meetingPointsQuery, settleInFlightRow } from '../../lib/queryPersist';
import { isInFlight, rowKey } from '@festie/shared/utils/inFlightRows';
import { crewFormCopy } from '@festie/shared/utils/crewFormCopy';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';

// A plain poll has no set to anchor a set-start close to.
const PLAIN_POLL_END_CHOICES = POLL_END_CHOICES.filter((c) => c.id !== 'setStart');

// Lead time (minutes) for the reminder seeded when a schedule poll closes —
// mirrors the festival reminder defaults.
const SCHEDULE_POLL_REMINDER_LEAD = 15;

interface Props {
  crewId: string;
  currentUserId: string;
  isOwner: boolean;
  /** Archived festival: no create, vote or end controls. */
  readOnly?: boolean;
}

export default function PollsTab({ crewId, currentUserId, isOwner, readOnly = false }: Props) {
  const { toast, toastError } = useToast();
  const { select, warning } = useHaptics();
  const qc = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [showSchedule, setShowSchedule] = useState(false);
  // Each form opens into view with focus inside and hands focus back to the button that opened it (ids create-poll-new, schedule-poll-new).
  const pollFormRef = useRevealForm<HTMLFormElement>(showForm ? 'new' : null, 'create-poll-');
  const scheduleFormRef = useRevealForm<HTMLDivElement>(showSchedule ? 'new' : null, 'schedule-poll-');
  const [confirmClosePollId, setConfirmClosePollId] = useState<string | null>(null);
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState<string[]>(['', '']);
  const [endChoice, setEndChoice] = useState<PollEndChoice>('none');
  const [multiAnswer, setMultiAnswer] = useState(false);
  const [showDecided, setShowDecided] = useState(false);
  // Ending a poll unmounts its End poll button; once it lands in Decided, move focus to that toggle.
  const focusDecidedRef = useRef(false);
  const [meetHint, setMeetHint] = useState(false);

  // Close goes through the crewStore: the server picks the winner from the
  // poll's stored set_refs and creates the meeting point. saveReminder is
  // injected so crewStore stays decoupled from the festival store.
  const closePollStore = useCrewStore((s) => s.closePoll);
  const festivalId = useFestivalStore((s) => s.currentFestival?.id ?? null);
  const timeZone = useFestivalStore((s) => resolveFestivalTimeZone(s.currentFestival));
  const stages = useFestivalStore((s) => s.stages);
  const activeCrew = useCrewStore((s) => s.activeCrew);
  const members = activeCrew?.members ?? [];
  const picks = useFestivalDataStore((s) => s.currentProfile?.picks) ?? {};
  const crewFestivalIsCurrent = !!festivalId && activeCrew?.festivalId === festivalId;

  const {
    data: polls = [],
    error,
    isLoading,
    isPending,
    fetchStatus,
    isError,
    refetch,
  } = useQuery<CrewPoll[]>({
    queryKey: ['polls', crewId],
    queryFn: () => fetchCrewPolls(crewId),
    enabled: !!crewId,
  });

  const createPoll = useMutation({
    mutationFn: (payload: { question: string; options: string[]; closesAt?: string; multiAnswer: boolean }) => createCrewPoll(crewId, payload),
    // Show the poll and close the form at once; the POST answer swaps in the real row under the same key.
    onMutate: (payload) => {
      const form = { question, options, endChoice, multiAnswer, meetHint };
      const placeholder = insertInFlightRow<CrewPoll>(
        qc,
        'polls',
        crewId,
        (id) => ({
          id,
          crew_id: crewId,
          created_by: currentUserId,
          question: payload.question,
          options: payload.options,
          votes: [],
          closes_at: payload.closesAt ?? null,
          closed: false,
          multi_answer: payload.multiAnswer,
          created_at: new Date().toISOString(),
        }),
        reset,
      );
      return { placeholderId: placeholder.id, form };
    },
    onSuccess: (result, payload, ctx) => {
      const outcome = writeOutcomeOf(result);
      const created = (result as { poll?: CrewPoll }).poll;
      if (outcome === 'queued') {
        // Queued offline: show the poll now, marked "Not sent yet".
        const queued: CrewPoll = {
          ...(result as CrewPoll),
          ...payload,
          created_by: currentUserId,
          votes: [],
          _optimistic: true,
        };
        settleInFlightRow(qc, 'polls', crewId, ctx.placeholderId, queued);
      } else if (created) {
        settleInFlightRow(qc, 'polls', crewId, ctx.placeholderId, {
          ...created,
          options: Array.isArray(created.options) ? created.options : payload.options,
          votes: created.votes ?? [],
        });
      } else {
        dropInFlightRow(qc, 'polls', crewId, ctx.placeholderId);
        qc.invalidateQueries({ queryKey: ['polls', crewId] });
      }
      toast(writeOutcomeMessage(outcome, 'Poll created'), outcome === 'queued' ? 'info' : 'success');
    },
    onError: (e, _payload, ctx) => {
      if (ctx) {
        dropInFlightRow(qc, 'polls', crewId, ctx.placeholderId);
        // Hand the typed poll back so the user can send it again.
        setQuestion(ctx.form.question);
        setOptions(ctx.form.options);
        setEndChoice(ctx.form.endChoice);
        setMultiAnswer(ctx.form.multiAnswer);
        setMeetHint(ctx.form.meetHint);
        setShowForm(true);
      }
      toastError(e, "Couldn't create poll. Try again.");
    },
  });

  const vote = useMutation({
    mutationFn: ({ pollId, optionIndexes }: { pollId: string; optionIndexes: number[] }) =>
      voteCrewPoll(crewId, pollId, optionIndexes),
    // Show the vote at once; restore the snapshot if the request fails.
    onMutate: async ({ pollId, optionIndexes }) => {
      await qc.cancelQueries({ queryKey: ['polls', crewId] });
      const previous = qc.getQueryData<CrewPoll[]>(['polls', crewId]);
      qc.setQueryData<CrewPoll[]>(['polls', crewId], (old) =>
        old?.map((p) =>
          p.id === pollId
            ? {
                ...p,
                votes: [
                  ...p.votes.filter((v) => v.user_id !== currentUserId),
                  ...optionIndexes.map((option) => ({ option, user_id: currentUserId })),
                ],
              }
            : p,
        ),
      );
      return { previous };
    },
    onError: (e, _vars, ctx) => {
      if (ctx?.previous) qc.setQueryData(['polls', crewId], ctx.previous);
      warning();
      toastError(e, "Couldn't submit your vote. Try again.");
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['polls', crewId] }),
  });

  const close = useMutation({
    // The server creates a SCHEDULE poll's meeting point on close (from the
    // stored set_refs) for the whole crew; the store upserts it and this device
    // seeds the closer's reminder. Plain polls close exactly as before. The
    // reminder seeder is bound to the festival store's saveReminder.
    mutationFn: async (pollId: string) => {
      const knownPoints = new Set(useCrewStore.getState().meetingPoints.map((m) => m.id));
      await closePollStore(crewId, pollId, {
        // Reminders save into the current festival's profile, so seed one only when the crew's festival is open (as mobile does).
        festivalId: crewFestivalIsCurrent ? (festivalId ?? undefined) : undefined,
        seedReminder: (setId, fId) =>
          useFestivalDataStore.getState().saveReminder({
            festivalId: fId,
            setId,
            minutes: SCHEDULE_POLL_REMINDER_LEAD,
          }),
      });
      // closePoll upserts the new meeting point into the store; find it by id.
      return useCrewStore.getState().meetingPoints.find((m) => !knownPoints.has(m.id)) ?? null;
    },
    onSuccess: (meetingPoint) => {
      focusDecidedRef.current = true;
      qc.invalidateQueries({ queryKey: ['polls', crewId] });
      qc.invalidateQueries({ queryKey: ['meeting-points', crewId] });
      toast(meetingPoint ? `Poll ended. ${meetingPoint.label} is now a meeting point.` : 'Poll ended', 'success');
    },
    onError: (e) => toastError(e, "Couldn't end poll. Try again."),
  });

  const nudge = useMutation({
    mutationFn: (pollId: string) => useCrewStore.getState().nudgePoll(crewId, pollId),
    onSuccess: (n) => {
      qc.invalidateQueries({ queryKey: ['polls', crewId] });
      toast(`Reminder sent to ${n} ${n === 1 ? 'person' : 'people'}.`, 'success');
    },
    onError: (e) => toastError(e, "Couldn't send the reminder. Try again."),
  });

  function addToPicks(setId: string) {
    if (!festivalId) return;
    useFestivalDataStore
      .getState()
      .savePick({ festivalId, setId, priority: 'want-to-see' })
      .then(() => toast('Added to your picks', 'success'))
      .catch((e) => toastError(e, "Couldn't add to your picks. Try again."));
  }

  async function startMeetWhere() {
    const points = await qc
      .fetchQuery(meetingPointsQuery(crewId))
      .catch(() => [] as CrewMeetingPoint[]);
    const picked = meetWherePollOptions({
      homeBase: activeCrew?.homeBaseLocation,
      meetingPoints: points.map((m) => ({ label: m.label })),
      stages,
    });
    setQuestion('Meet where?');
    setOptions(picked.length >= 2 ? picked : [...picked, ...Array<string>(2 - picked.length).fill('')]);
    setMeetHint(picked.length < 2);
    setShowForm(true);
  }

  function reset() {
    setQuestion('');
    setOptions(['', '']);
    setEndChoice('none');
    setMultiAnswer(false);
    setMeetHint(false);
    setShowForm(false);
  }
  function addOpt() {
    setOptions((prev) => (prev.length < 4 ? [...prev, ''] : prev));
  }
  function removeOpt(i: number) {
    setOptions((prev) => (prev.length > 2 ? prev.filter((_, idx) => idx !== i) : prev));
  }
  function updateOpt(i: number, v: string) {
    setOptions((prev) => prev.map((o, idx) => (idx === i ? v : o)));
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const q = question.trim();
    const opts = options.map((o) => o.trim()).filter(Boolean);
    if (!q || opts.length < 2 || opts.length > 4) return;
    createPoll.mutate({ question: q, options: opts, closesAt: pollClosesAt(endChoice, Date.now()), multiAnswer });
  }

  function handleVote(pollId: string, optionIndex: number) {
    const poll = polls.find((p) => p.id === pollId);
    if (!poll || isInFlight(poll)) return;
    select();
    const mine = tallyPoll(poll, currentUserId).myIndexes;
    vote.mutate({ pollId, optionIndexes: nextVoteIndexes(poll, mine, optionIndex) });
  }

  const pollState = openPollState(polls);
  const { open: openPolls, decided } = splitPolls(polls);

  useEffect(() => {
    if (!focusDecidedRef.current || decided.length === 0) return;
    focusDecidedRef.current = false;
    document.getElementById('polls-decided-toggle')?.focus();
  }, [decided.length]);

  if (isPending && fetchStatus === 'paused')
    return (
      <div>
        <EmptyState
          illustration="offline"
          title="You're offline"
          description="Polls load once you're back online."
          cta={{ label: RETRY_LABEL, onClick: () => refetch() }}
        />
      </div>
    );
  if (isLoading)
    return (
      <SkeletonGroup className="space-y-2">
        <Skeleton variant="card" />
        <Skeleton variant="card" />
      </SkeletonGroup>
    );
  if (isError && polls.length === 0)
    return (
      <div>
        <EmptyState
          illustration="loadError"
          title="Couldn't load polls"
          description={loadErrorMessage(error, 'Something went wrong loading polls.')}
          cta={{ label: RETRY_LABEL, onClick: () => refetch() }}
        />
      </div>
    );

  const canCreate = !!question.trim() && options.filter((o) => o.trim()).length >= 2;

  return (
    <div className="space-y-3">
      <StaleNote show={isError} onRetry={() => void refetch()} />
      {readOnly ? (
        <p className="text-sm text-text-secondary">{crewFormCopy.readOnly}</p>
      ) : showSchedule ? (
        <div ref={scheduleFormRef}>
          <SchedulePollComposer
            crewId={crewId}
            festivalIsCurrent={crewFestivalIsCurrent}
            onCreated={() => {
              // The composer writes to crewStore (carrying the set linkage); mirror
              // it into the query-driven list so it renders immediately.
              qc.invalidateQueries({ queryKey: ['polls', crewId] });
              setShowSchedule(false);
            }}
            onCancel={() => setShowSchedule(false)}
          />
        </div>
      ) : !showForm ? (
        <div className="space-y-2">
          <Button
            id="create-poll-new"
            variant="primary"
            onClick={() => setShowForm(true)}
            disabled={pollState.atCap}
            aria-describedby={pollState.atCap ? 'poll-cap-note' : undefined}
            className="w-full min-h-11"
          >
            <Plus className="w-4 h-4" aria-hidden="true" /> Create poll
          </Button>
          <Button
            id="schedule-poll-new"
            variant="secondary"
            onClick={() => setShowSchedule(true)}
            disabled={pollState.atCap}
            aria-describedby={pollState.atCap ? 'poll-cap-note' : undefined}
            className="w-full min-h-11"
          >
            <CalendarClock className="w-4 h-4" aria-hidden="true" /> Which set? (from the lineup)
          </Button>
          <Button
            variant="secondary"
            onClick={startMeetWhere}
            disabled={pollState.atCap}
            aria-describedby={pollState.atCap ? 'poll-cap-note' : undefined}
            className="w-full min-h-11"
          >
            <MapPin className="w-4 h-4" aria-hidden="true" /> Meet where?
          </Button>
          {pollState.text && (
            <p id="poll-cap-note" className="text-sm text-text-muted">
              {pollState.text}
            </p>
          )}
        </div>
      ) : (
        <form ref={pollFormRef} onSubmit={submit} className="p-3 rounded-xl bg-bg-card border border-border space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-text-primary">New poll</h3>
            <IconButton label="Cancel" icon={<X className="w-5 h-5" />} onClick={reset} />
          </div>
          <Input
            label="Question"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="What should we decide?"
            maxLength={500}
            required
          />
          <div>
            <span id="poll-options-label" className="block text-sm font-medium text-text-primary mb-2">
              Options (2–4)
            </span>
            <div className="space-y-2" role="group" aria-labelledby="poll-options-label">
              {options.map((o, i) => (
                <div key={`opt-${i}`} className="flex items-end gap-2">
                  <Input
                    label={`Option ${i + 1}`}
                    className="min-h-11"
                    value={o}
                    onChange={(e) => updateOpt(i, e.target.value)}
                    maxLength={200}
                    required={i < 2}
                  />
                  {options.length > 2 && (
                    <IconButton
                      label={`Remove option ${i + 1}`}
                      variant="danger"
                      icon={<X className="w-4 h-4" />}
                      onClick={() => removeOpt(i)}
                    />
                  )}
                </div>
              ))}
            </div>
            {options.length < 4 && (
              <button
                type="button"
                onClick={addOpt}
                className="min-h-11 mt-2 text-sm text-accent-aqua hover:opacity-80 flex items-center gap-1"
              >
                <Plus className="w-4 h-4" aria-hidden="true" /> Add option
              </button>
            )}
            {meetHint && (
              <p className="mt-1 text-xs text-text-muted">Add a meeting point or Home Base to fill this in.</p>
            )}
          </div>
          <PollEndPicker labelId="poll-ends-label" value={endChoice} onChange={setEndChoice} choices={PLAIN_POLL_END_CHOICES} />
          <Checkbox label="Allow more than one answer" checked={multiAnswer} onChange={(e) => setMultiAnswer(e.target.checked)} />
          <Button
            type="submit"
            variant="primary"
            className="w-full min-h-11"
            disabled={!canCreate}
            aria-describedby={canCreate ? undefined : 'poll-submit-hint'}
          >
            Create
          </Button>
          {!canCreate && (
            <p id="poll-submit-hint" className="text-xs text-text-muted">
              {crewFormCopy.poll.needsFields}
            </p>
          )}
        </form>
      )}

      {polls.length === 0 ? (
        readOnly ? null : <EmptyState
          illustration="emptyList"
          compact
          title="No polls yet"
          description="Ask the crew something."
        />
      ) : (
        <ul className="space-y-3">
          {openPolls.map((p, idx) => (
            <li key={rowKey(p)}>
            <PollItem
              poll={p}
              index={idx}
              currentUserId={currentUserId}
              isOwner={isOwner}
              readOnly={readOnly}
              isVotePending={(vote.isPending && vote.variables?.pollId === p.id) || isInFlight(p)}
              isClosePending={(close.isPending && close.variables === p.id) || isInFlight(p)}
              members={members}
              timeZone={timeZone}
              picks={picks}
              onVote={handleVote}
              onClose={setConfirmClosePollId}
              onNudge={nudge.mutate}
              onAddToPicks={crewFestivalIsCurrent ? addToPicks : undefined}
            />
            </li>
          ))}
          {decided.length > 0 && (
            <li>
            <button
              type="button"
              id="polls-decided-toggle"
              aria-expanded={showDecided}
              onClick={() => setShowDecided((v) => !v)}
              className="min-h-11 text-sm text-text-secondary hover:text-text-primary"
            >
              Decided ({decided.length})
            </button>
            </li>
          )}
          {showDecided &&
            decided.map((p, idx) => (
              <li key={rowKey(p)}>
              <PollItem
                poll={p}
                index={idx}
                currentUserId={currentUserId}
                isOwner={isOwner}
                readOnly={readOnly}
                isVotePending={(vote.isPending && vote.variables?.pollId === p.id) || isInFlight(p)}
                isClosePending={(close.isPending && close.variables === p.id) || isInFlight(p)}
                members={members}
                timeZone={timeZone}
                picks={picks}
                onVote={handleVote}
                onClose={setConfirmClosePollId}
                onNudge={nudge.mutate}
                onAddToPicks={crewFestivalIsCurrent ? addToPicks : undefined}
              />
              </li>
            ))}
        </ul>
      )}
      <ConfirmDialog
        open={confirmClosePollId !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmClosePollId(null);
        }}
        title="End this poll?"
        description={crewCopy.endPoll(!!polls.find((p) => p.id === confirmClosePollId)?.set_refs?.some((r) => r != null))}
        confirmLabel="End poll"
        onConfirm={() => {
          if (confirmClosePollId) close.mutate(confirmClosePollId);
          setConfirmClosePollId(null);
        }}
      />
    </div>
  );
}

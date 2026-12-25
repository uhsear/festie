import { useEffect, useId, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Check } from 'lucide-react';
import { SET_SHEET_COPY } from '@festie/shared/constants';
import { useNotificationPrefsStore } from '@festie/shared/stores';
import { useFestivalReadOnly } from '@festie/shared/hooks';
import { REMINDER_LEAD_MINUTES, reminderCanFire } from '@festie/shared/utils';
import { usePushNotifications } from '../../hooks/usePushNotifications';
import { useNow } from '../../hooks/useSetStatus';
import { reminderDeliveryState } from '../../lib/reminderDeliveryState';
import { useToast } from '../../lib/toastContext';
import { cn } from '../../lib/utils';
import SectionLabel from './SectionLabel';

interface Props {
  myReminder: number | undefined;
  /** True when `myReminder` is the must-see default; tapping it pins it as an explicit reminder. */
  reminderIsDefault?: boolean;
  reminderBusy: number | null | 'clear';
  onReminderClick: (minutes: number | null) => Promise<void>;
  /** Set start (epoch ms). A time that has already passed cannot be chosen. */
  startMs?: number;
}

const baseButtonClass =
  'flex-1 py-2.5 min-h-[44px] rounded-full text-center bg-bg-card border-2 border-border-input cursor-pointer transition-[background-color,border-color,scale] duration-(--duration-med) ease-(--ease-standard) text-text-primary touch-manipulation appearance-none hover:border-text-muted hover:bg-bg-card-hover press-scale focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2';

// Inline in a 12px sentence: -my-3 keeps the 44px target from opening a 44px line box.
const problemLinkClass =
  'inline-flex items-center min-h-[44px] -my-3 px-2 underline cursor-pointer focus-visible:outline-2 focus-visible:outline-accent-aqua';

export default function DetailReminderPicker({
  myReminder,
  reminderIsDefault = false,
  reminderBusy,
  onReminderClick,
  startMs,
}: Props) {
  const nowMs = useNow();
  const navigate = useNavigate();
  const titleId = useId();
  const [turningOn, setTurningOn] = useState(false);
  const [turnOnResult, setTurnOnResult] = useState('');
  // An archived festival is read-only: the controls stay visible but disabled, and the note at the top of the sheet says why.
  const readOnly = useFestivalReadOnly();
  const { toastError } = useToast();
  const push = usePushNotifications();
  const { unsupportedReason, requestPermission, registerToken } = push;
  const setRemindersPref = useNotificationPrefsStore((s) => s.prefs.setReminders);
  const loadPrefs = useNotificationPrefsStore((s) => s.loadPrefs);

  useEffect(() => {
    loadPrefs().catch((err) => console.warn('Could not load notification preferences', err));
  }, [loadPrefs]);

  const problem = reminderDeliveryState(push, myReminder != null, setRemindersPref);

  // Ask only from this button, after the user set a reminder; never on mount.
  const turnOn = async () => {
    if (turningOn) return;
    setTurningOn(true);
    setTurnOnResult('');
    try {
      const result = await requestPermission();
      if (result === 'granted') {
        await registerToken();
        setTurnOnResult('Notifications are on.');
      } else {
        setTurnOnResult("Notifications weren't turned on.");
      }
    } catch (e) {
      toastError(e, "Couldn't turn on notifications. Try again.");
    } finally {
      setTurningOn(false);
    }
  };

  return (
    <div>
      <SectionLabel as="h3" id={titleId} className="mt-3">
        Remind me before it starts
      </SectionLabel>
      <div role="group" aria-labelledby={titleId} className={cn('flex gap-2', problem || reminderIsDefault ? 'mb-2' : 'mb-6')}>
        {REMINDER_LEAD_MINUTES.map((m) => {
          const active = myReminder === m;
          const isThisBusy = reminderBusy === m;
          // A tap clears an explicit reminder, also one that has fired. A tap on the default saves it.
          const clears = active && !reminderIsDefault;
          // The active chip keeps its fill (aria-disabled) while it is locked.
          const locked = reminderBusy !== null || readOnly || (!clears && !reminderCanFire(startMs, m, nowMs));
          return (
            <button
              key={m}
              className={cn(baseButtonClass, active && 'border-accent-aqua bg-[var(--color-aqua-a08)]')}
              type="button"
              aria-pressed={active ? 'true' : 'false'}
              aria-label={SET_SHEET_COPY.reminder.chipA11y(m)}
              aria-busy={isThisBusy ? 'true' : 'false'}
              disabled={locked && !active}
              aria-disabled={locked && active ? 'true' : undefined}
              onClick={async (e) => {
                e.preventDefault();
                e.stopPropagation();
                // nowMs moves once a minute, so check the real time again.
                if (locked || (!clears && !reminderCanFire(startMs, m))) return;
                await onReminderClick(clears ? null : m);
              }}
            >
              <div className="flex items-center justify-center gap-1 text-[length:var(--font-size-12)] font-bold">
                {active && <Check className="h-3 w-3 shrink-0" aria-hidden="true" />}
                {SET_SHEET_COPY.reminder.chipLabel(m)}
              </div>
            </button>
          );
        })}
      </div>
      {reminderIsDefault && (
        <div className={cn('text-xs text-text-secondary', problem ? 'mb-2' : 'mb-6')}>
          Default for must-see picks. Pick another time to change it, or{' '}
          <button type="button" className={problemLinkClass} onClick={() => void navigate({ to: '/account', hash: 'notifications' })}>
            turn it off in More
          </button>
          .
        </div>
      )}
      {/* Mounted from the start so screen readers announce the text when it is filled in. */}
      <div
        role="status"
        className={cn(
          problem ? 'mb-6 text-xs text-accent-amber' : turnOnResult ? 'mb-6 text-xs text-text-secondary' : 'sr-only',
        )}
      >
        {(problem === 'not-enabled' || problem === 'not-subscribed') && (
          <>
            {problem === 'not-enabled'
              ? "Notifications are off, so this reminder can't reach you."
              : "This browser isn't subscribed to notifications, so this reminder can't reach you."}{' '}
            <button
              type="button"
              className={problemLinkClass}
              disabled={turningOn}
              aria-busy={turningOn ? 'true' : 'false'}
              onClick={() => void turnOn()}
            >
              {turningOn ? 'Turning on…' : 'Turn on'}
            </button>
          </>
        )}
        {problem === 'denied' &&
          `Notifications are blocked for ${window.location.host}. Allow them in your browser settings to get this reminder.`}
        {problem === 'ios-needs-install' && 'To get reminders on iPhone, add Festie to your Home Screen first.'}
        {problem === 'unsupported' &&
          (unsupportedReason === 'not-configured'
            ? "Reminders aren't set up on this server."
            : "This browser can't show reminders. Use the Festie app or another browser.")}
        {problem === 'pref-off' && (
          <>
            Reminders are off in More.{' '}
            <button type="button" className={problemLinkClass} onClick={() => void navigate({ to: '/account', hash: 'notifications' })}>
              Turn on in More
            </button>
          </>
        )}
        {turnOnResult && <span className="block">{turnOnResult}</span>}
      </div>
    </div>
  );
}

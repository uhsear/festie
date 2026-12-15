import { useState, useCallback, useEffect, useRef } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { X, Users, Bell, Check, ChevronRight } from 'lucide-react';
import { ONBOARDING_SLIDES_SHARED } from '@festie/shared';
import { ONBOARDING_COPY } from '@festie/shared/constants';
import { useAuthStore, useFestivalStore } from '@festie/shared/stores';
import {
  formatFestivalDateRange,
  getIntroSteps,
  introCrewAction,
  introFestivalChoices,
  nextIntroStep,
} from '@festie/shared/utils';
import type { IntroCrewChoice, IntroStepKey } from '@festie/shared/utils';
import RovingGroup from '../ui/RovingGroup';
import IntroLineup from './IntroLineup';
import { useToast } from '../../lib/toastContext';
import Button from '../ui/Button';
import IconButton from '../ui/IconButton';
import { useKeyboardTrap } from '../../hooks/useKeyboardTrap';
import { cn } from '../../lib/utils';
import { readPendingInviteCode } from '../auth/invite';

const STORAGE_KEY = 'festie_onboarding_completed';

function isOnboardingCompleted(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function markOnboardingCompleted(): void {
  try {
    localStorage.setItem(STORAGE_KEY, 'true');
  } catch {
    // localStorage unavailable — silently ignore
  }
}

interface OnboardingProps {
  /**
   * Hold the walkthrough while another prompt (the "Join this crew?" dialog)
   * is open, so the two never stack. It appears once the prompt closes.
   */
  suspended?: boolean;
}

// Copy comes from ONBOARDING_SLIDES_SHARED and ONBOARDING_COPY (@festie/shared) for web/mobile parity.
// Icons are web-specific (lucide).
const SLIDE_ICON: Record<'crew' | 'reminders', React.ReactNode> = {
  crew: <Users className="w-10 h-10 text-accent-aqua" />,
  reminders: <Bell className="w-10 h-10 text-accent-aqua" />,
};

export default function Onboarding({ suspended = false }: OnboardingProps) {
  const [pending, setPending] = useState(() => {
    if (isOnboardingCompleted()) return false;
    // Arriving through an invite link: the join prompt is the first run, so
    // skip the walkthrough instead of stacking it on top.
    if (readPendingInviteCode()) {
      markOnboardingCompleted();
      return false;
    }
    return true;
  });
  const visible = pending && !suspended;
  const festivals = useFestivalStore((s) => s.festivals);
  const currentFestival = useFestivalStore((s) => s.currentFestival);
  const selectFestival = useFestivalStore((s) => s.selectFestival);
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();
  const { toastError } = useToast();
  const steps = getIntroSteps(festivals.length);
  const [stepKey, setStepKey] = useState<IntroStepKey>('plan');
  const { choices, defaultId } = introFestivalChoices(festivals, currentFestival?.id ?? null);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const selectedId = pickedId ?? defaultId;
  const cardRef = useRef<HTMLDivElement>(null);

  const dismiss = useCallback(() => {
    markOnboardingCompleted();
    setPending(false);
  }, []);

  // Record the first showing, so a reload without Skip does not bring the walkthrough back.
  useEffect(() => {
    if (visible) markOnboardingCompleted();
  }, [visible]);

  // Focus management + keyboard trap. The shared hook moves initial focus to
  // the card itself on mount (not the close button, which would show a keyboard
  // ring to mouse and touch users on first load), wraps Tab / Shift+Tab so focus can't escape to the page
  // behind the modal, closes on Escape (WCAG 2.1.2), and restores focus to the
  // previously-focused element on unmount.
  useKeyboardTrap(cardRef, visible, dismiss, 'container');

  // Prevent the page behind the modal from scrolling while onboarding is open.
  useEffect(() => {
    if (!visible) return;
    const { documentElement, body } = document;
    const prevBody = body.style.overflow;
    const prevHtml = documentElement.style.overflow;
    body.style.overflow = 'hidden';
    documentElement.style.overflow = 'hidden';
    return () => {
      body.style.overflow = prevBody;
      documentElement.style.overflow = prevHtml;
    };
  }, [visible]);

  const [advancing, setAdvancing] = useState(false);
  const handleNext = useCallback(async () => {
    if (advancing) return;
    if (stepKey === 'festival' && selectedId && selectedId !== currentFestival?.id) {
      setAdvancing(true);
      try {
        await selectFestival(selectedId);
      } catch (err) {
        toastError(err, "Couldn't open that festival. Pick it from the festival menu.");
      } finally {
        setAdvancing(false);
      }
    }
    const next = nextIntroStep(steps, stepKey);
    if (next) {
      setStepKey(next);
    }
  }, [advancing, stepKey, steps, selectedId, currentFestival?.id, selectFestival, toastError]);

  // Focus the card after the step renders, so its label already names the new step.
  // The focused Next button may unmount on the last step; the card keeps focus inside the dialog.
  const shownStepRef = useRef(stepKey);
  useEffect(() => {
    if (shownStepRef.current === stepKey) return;
    shownStepRef.current = stepKey;
    cardRef.current?.focus();
  }, [stepKey]);

  const handleCrewChoice = (choice: IntroCrewChoice) => {
    const { start, needsAccount } = introCrewAction(choice, !!user);
    dismiss();
    if (!start) return;
    if (needsAccount) void navigate({ to: '/register', search: { next: `/crew?start=${start}` } });
    else void navigate({ to: '/crew', search: { start } });
  };

  if (!visible) return null;

  const stepNumber = steps.indexOf(stepKey) + 1;
  const slide = ONBOARDING_SLIDES_SHARED.find((x) => x.key === stepKey);
  const isGoing = stepKey === 'going';
  // Focus lands on the card after each step change, so the group name is what a screen reader announces.
  const stepTitle =
    stepKey === 'festival' ? ONBOARDING_COPY.festival.title : isGoing ? ONBOARDING_COPY.going.title : slide?.title;

  return (
    <div
      className="fixed inset-0 flex overflow-y-auto p-4"
      style={{ zIndex: 'var(--z-modal)' }}
      role="dialog"
      aria-modal="true"
      aria-label={ONBOARDING_COPY.dialogLabel}
    >
      {/* Backdrop */}
      <div className="absolute inset-0 bg-[var(--color-scrim)] backdrop-blur-sm" onClick={dismiss} aria-hidden="true" />

      {/* Card */}
      <div
        ref={cardRef}
        tabIndex={-1}
        role="group"
        aria-label={stepTitle}
        data-focus-sink
        className={cn(
          'relative my-auto mx-auto w-full max-w-sm max-h-[calc(100dvh-2rem)] overflow-hidden rounded-2xl border border-border-light',
          'bg-bg-primary shadow-2xl flex flex-col items-center text-center',
        )}
      >
        {/* Close button */}
        <div className="absolute top-2 right-2">
          <IconButton icon={<X className="w-5 h-5" />} label="Dismiss onboarding" onClick={dismiss} />
        </div>

        {/* Scrolls on short viewports or large text; the actions row below stays visible. */}
        <div className="flex min-h-0 w-full flex-1 flex-col items-center overflow-y-auto p-6 pb-0">
        {/* Step visual: the scripted lineup on the plan slide, a glyph on the others. */}
        {stepKey === 'plan' ? (
          <div className="mt-6 mb-4 flex w-full justify-center">
            <IntroLineup />
          </div>
        ) : stepKey === 'crew' || stepKey === 'reminders' ? (
          <div className="mt-2 mb-4 flex items-center justify-center w-20 h-20 rounded-full bg-bg-card border border-border">
            {SLIDE_ICON[stepKey]}
          </div>
        ) : null}

        {/* Step content */}
        {slide && (
          <div className={cn('flex flex-col', stepKey === 'plan' ? 'w-full items-start text-left' : 'items-center')}>
            <h2 className="text-xl font-display font-bold text-text-primary mb-2">{slide.title}</h2>
            <p className="text-sm text-text-secondary leading-relaxed max-w-xs mb-6">{slide.description}</p>
          </div>
        )}
        {stepKey === 'festival' && (
          <>
            <h2 className="text-xl font-display font-bold text-text-primary mb-2 mt-6">
              {ONBOARDING_COPY.festival.title}
            </h2>
            <p className="text-sm text-text-secondary leading-relaxed max-w-xs mb-4">
              {ONBOARDING_COPY.festival.description}
            </p>
            <RovingGroup
              itemRole="radio"
              role="radiogroup"
              aria-label={ONBOARDING_COPY.festival.title}
              className="flex w-full flex-col gap-2 mb-6"
            >
              {choices.map((f) => {
                const selected = f.id === selectedId;
                const dates = formatFestivalDateRange(f.startDate, f.endDate);
                return (
                  <button
                    key={f.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setPickedId(f.id)}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-lg border px-3 py-2 min-h-[52px] text-left cursor-pointer',
                      selected ? 'border-accent-aqua' : 'border-border',
                    )}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-text-primary">{f.name}</span>
                      {dates && <span className="block truncate text-xs text-text-muted">{dates}</span>}
                    </span>
                    {selected && <Check className="w-4 h-4 shrink-0 text-accent-aqua" aria-hidden="true" />}
                  </button>
                );
              })}
            </RovingGroup>
          </>
        )}
        {isGoing && (
          <>
            <h2 className="text-xl font-display font-bold text-text-primary mb-2 mt-6">
              {ONBOARDING_COPY.going.title}
            </h2>
            <p className="text-sm text-text-secondary leading-relaxed max-w-xs mb-4">
              {ONBOARDING_COPY.going.description}
            </p>
            <div className="flex w-full flex-col gap-2 mb-4">
              <Button variant="primary" size="md" className="w-full" onClick={() => handleCrewChoice('start')}>
                {ONBOARDING_COPY.going.start}
              </Button>
              <Button variant="secondary" size="md" className="w-full" onClick={() => handleCrewChoice('join')}>
                {ONBOARDING_COPY.going.join}
              </Button>
              <Button variant="ghost" size="md" className="w-full" onClick={() => handleCrewChoice('solo')}>
                {ONBOARDING_COPY.going.solo}
              </Button>
            </div>
            {!user && (
              <p className="mb-4 text-sm text-text-secondary">
                {ONBOARDING_COPY.signInPrompt}{' '}
                <button
                  type="button"
                  className="min-h-11 font-semibold text-accent-aqua cursor-pointer"
                  onClick={() => {
                    dismiss();
                    void navigate({ to: '/login' });
                  }}
                >
                  {ONBOARDING_COPY.signIn}
                </button>
              </p>
            )}
          </>
        )}

        </div>

        {/* Step indicators */}
        <div className="flex w-full shrink-0 flex-col items-center p-6 pt-4">
        <div
          className="flex items-center gap-2 mb-6"
          role="progressbar"
          aria-label={`Step ${stepNumber} of ${steps.length}`}
          aria-valuemin={1}
          aria-valuemax={steps.length}
          aria-valuenow={stepNumber}
        >
          {steps.map((k) => (
            <div
              key={k}
              aria-hidden="true"
              className={cn(
                'h-1.5 rounded-full transition-[width,background-color] duration-(--duration-slow)',
                k === stepKey ? 'w-6 bg-accent-aqua' : 'w-1.5 bg-text-muted/30',
              )}
            />
          ))}
        </div>

        {/* Actions */}
        <div className="flex w-full gap-3">
          <Button variant="ghost" size="md" className="flex-1" onClick={dismiss}>
            {ONBOARDING_COPY.skip}
          </Button>
          {!isGoing && (
            <Button variant="primary" size="md" className="flex-1" disabled={advancing} onClick={() => void handleNext()}>
              <span className="flex items-center gap-1">
                {ONBOARDING_COPY.next}
                <ChevronRight className="w-4 h-4" />
              </span>
            </Button>
          )}
        </div>
        </div>
      </div>
    </div>
  );
}

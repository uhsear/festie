import { INTRO_REPLAY_COPY } from '@festie/shared/constants';
import Button from '../ui/Button';
import { ONBOARDING_STORAGE_KEY } from '../features/onboardingStorage';


/** Clears the onboarding flag and reloads home, where the intro shows again. */
export default function ReplayIntroRow() {
  const replay = () => {
    try {
      localStorage.removeItem(ONBOARDING_STORAGE_KEY);
    } catch {
      // localStorage unavailable: the reload below still lands on home.
    }
    window.location.assign('/');
  };

  return (
    <div className="flex items-center gap-3 border-b border-border-light py-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-text-primary">{INTRO_REPLAY_COPY.title}</p>
        <p className="text-xs text-text-muted">{INTRO_REPLAY_COPY.hint}</p>
      </div>
      <Button variant="secondary" size="sm" className="min-h-[44px] shrink-0" onClick={replay} aria-label={INTRO_REPLAY_COPY.a11y}>
        {INTRO_REPLAY_COPY.button}
      </Button>
    </div>
  );
}

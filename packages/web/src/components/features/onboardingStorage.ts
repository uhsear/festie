export const ONBOARDING_STORAGE_KEY = 'festie_onboarding_completed';

/** Kept apart from Onboarding.tsx so the app shell can ask the question without loading the walkthrough. */
export function isOnboardingCompleted(): boolean {
  try {
    return localStorage.getItem(ONBOARDING_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function markOnboardingCompleted(): void {
  try {
    localStorage.setItem(ONBOARDING_STORAGE_KEY, 'true');
  } catch {
    // localStorage unavailable — silently ignore
  }
}

// What the account, password and sign-in screens say after a change. Apart from authStore.ts, which the first page load of the
// web app holds and which re-exports it.
export const PASSWORD_CHANGED_MESSAGE = 'Password changed. Other devices were signed out.';
export const ACCOUNT_REACTIVATED_MESSAGE = 'Welcome back. Your account deletion was cancelled.';
export const ACCOUNT_DELETION_EXPLAINER =
  'We delete your account 30 days after you ask. Sign in before then to cancel and keep your picks, notes and crews. After 30 days, everything is removed and cannot be recovered.';

export function accountDeletionNotice(deletionDate: string | null): string {
  const date = deletionDate ? new Date(deletionDate) : null;
  const when =
    date && !Number.isNaN(date.getTime())
      ? `on ${date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}`
      : 'in 30 days';
  return `Your account will be deleted ${when}. Sign in before then to keep it.`;
}

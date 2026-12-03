/** Show the verify-email banner while the signed-in user has an unverified email and has not dismissed it. */
export function shouldShowVerifyEmailBanner(
  user: { email?: string | null; emailVerified?: boolean } | null | undefined,
  dismissed: boolean,
): boolean {
  return !!user?.email && !user.emailVerified && !dismissed;
}

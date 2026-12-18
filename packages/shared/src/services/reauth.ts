import { api, ApiClientError } from './api';
import { redeemDiscordCode } from './oauth';

// Apart from ./admin so the sign-in and account flows do not pull the admin API into the first-paint chunk.
export const REAUTH_COPY = {
  title: "Confirm it's you",
  body: "Enter your password to continue. You won't be asked again for 15 minutes.",
  label: 'Password',
  button: 'Confirm',
} as const;

/**
 * A fresh credential for the re-auth prompt. Google and Apple send an ID token to /auth/reauth. Discord has no
 * ID token: the popup or in-app session returns a one-time `code`, which `withReauth` redeems instead (the
 * redeem call stamps the session). `appVerifier` is for the native app; the web flow uses its cookie.
 */
export type ReauthBody =
  | { provider: 'google' | 'apple'; idToken: string; nonce?: string; authorizationCode?: string }
  | { provider: 'discord'; code: string; appVerifier?: string };

/**
 * Runs `run`. If the server asks for a recent check, prompts once,
 * posts it to /auth/reauth and runs `run` again. `null` means the user cancelled.
 * `ask` returns a password string, or a ReauthBody for an account with no password.
 * With `retryWrongPassword`, a wrong password asks again with the server's message
 * instead of throwing, so a typo does not end the whole action.
 */
export async function withReauth<T>(
  run: () => Promise<T>,
  ask: (error?: string) => Promise<string | ReauthBody | null>,
  opts: { retryWrongPassword?: boolean } = {},
): Promise<T | null> {
  try {
    return await run();
  } catch (err) {
    if (!(err instanceof ApiClientError) || err.code !== 'REAUTH_REQUIRED') throw err;
  }
  let error: string | undefined;
  for (;;) {
    const answer = await ask(error);
    if (answer === null) return null;
    try {
      if (typeof answer !== 'string' && answer.provider === 'discord') {
        const result = await redeemDiscordCode(answer.code, answer.appVerifier);
        if (result.status !== 'reauth-ok') throw new Error('Discord did not confirm this session.');
      } else {
        await api.post('/auth/reauth', typeof answer === 'string' ? { password: answer } : answer);
      }
    } catch (err) {
      if (!opts.retryWrongPassword || !(err instanceof ApiClientError) || err.code !== 'PASSWORD_INCORRECT') throw err;
      error = err.message;
      continue;
    }
    return run();
  }
}

-- 131_discord_identity.sql
-- Sign in with Discord. Additive and idempotent. No transaction statements: the runner wraps each file.
--   user_identities.provider: also allows 'discord'. The CHECK from migration 083 is unnamed, so Postgres named it
--     user_identities_provider_check.
--   auth_oauth_states.kind: the three one-time kinds of the Discord redirect flow. 'discord_state' holds the flow
--     between /start and the callback, 'discord_result' holds the outcome between the callback and /redeem, and
--     'discord_link_ticket' lets the app start a link or reauth flow for a signed-in session.
--   users.share_picks_discord: the member's consent to show their picks to the Discord bot. Off by default.
ALTER TABLE user_identities DROP CONSTRAINT IF EXISTS user_identities_provider_check;
ALTER TABLE user_identities ADD CONSTRAINT user_identities_provider_check
  CHECK (provider IN ('google', 'apple', 'discord'));

ALTER TABLE auth_oauth_states DROP CONSTRAINT IF EXISTS auth_oauth_states_kind_check;
ALTER TABLE auth_oauth_states ADD CONSTRAINT auth_oauth_states_kind_check
  CHECK (kind IN ('nonce', 'signup', 'token', 'discord_state', 'discord_result', 'discord_link_ticket'));

ALTER TABLE users ADD COLUMN IF NOT EXISTS share_picks_discord BOOLEAN NOT NULL DEFAULT FALSE;

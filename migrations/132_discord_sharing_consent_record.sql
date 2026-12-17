-- 132_discord_sharing_consent_record.sql
-- A durable record of the grant behind users.share_picks_discord. Additive and idempotent. No transaction statements:
-- the runner wraps each file. The audit row that logs each choice is purged after 90 days, so these two columns
-- keep proof of the current grant (GDPR Art. 7(1)).
--   users.share_picks_discord_at: when the member turned sharing on.
--   users.share_picks_discord_copy_version: the DISCORD_CONSENT_VERSION of the consent text at that moment.
-- Both are NULL while sharing is off, and they are cleared with the flag on turn-off, unlink, a new Discord link and
-- account deletion. A grant made before this migration stays on with both columns NULL: there is nothing to claim.
ALTER TABLE users ADD COLUMN IF NOT EXISTS share_picks_discord_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS share_picks_discord_copy_version TEXT;

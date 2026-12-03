-- 128_drop_spotify_accounts.sql
-- Drops the Spotify user-OAuth token store created in 049. The Spotify user-OAuth flow no longer exists:
-- nothing reads or writes the table (the GDPR export stopped reading it in the same change).
-- Owner approved the table drop 2026-12-02 (purpose audit PA-034).
-- Idempotent, no BEGIN/COMMIT. Dropping the table also drops its index.

DROP TABLE IF EXISTS spotify_accounts;

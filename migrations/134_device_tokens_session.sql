-- 134_device_tokens_session.sql
-- The hashed session that registered the push token (user_sessions.token). A token gets pushes only while
-- that session exists, so every way of ending a session also stops that phone's pushes.
-- NULL marks a phone whose app cannot register again at sign-in (it does not send linkSession). A link would
-- silence it for good after a remote sign-out, so it stays live while its user has any session.
-- No foreign key on purpose: a cascade would delete the tokens of live phones if older code, which does not
-- carry the link over when it renews a session, ran again after a rollback.
ALTER TABLE device_tokens ADD COLUMN IF NOT EXISTS session_token TEXT;

-- 134_device_tokens_session.sql
-- Which session a push token follows, so that ending a session on purpose also stops that phone's pushes:
--   a hashed session token (user_sessions.token): gets pushes while that session exists.
--   NULL: a phone whose app cannot register again at sign-in (it does not send linkSession). A link would silence
--     it for good after a remote sign-out, so it gets pushes while its user has any session.
--   'expired', 'expired-unlinked': a token of the two kinds above whose session only ran out. It keeps its pushes
--     until the user signs out other devices or changes the password, or another account registers it.
-- No foreign key on purpose: a cascade would delete the tokens of live phones if older code, which does not
-- carry the link over when it renews a session, ran again after a rollback.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'device_tokens' AND column_name = 'session_token'
  ) THEN
    ALTER TABLE device_tokens ADD COLUMN IF NOT EXISTS session_token TEXT;
    -- Phones that get pushes today although their session already ran out keep them.
    UPDATE device_tokens d SET session_token = 'expired-unlinked'
    WHERE NOT EXISTS (SELECT 1 FROM user_sessions s WHERE s.user_id = d.user_id);
  END IF;
END $$;

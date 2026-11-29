-- 125_user_moderation.sql
-- Report and block a user (store policy for user-generated content). Additive.
--   user_blocks: one row per (blocker, blocked). It is one-way: the blocker stops seeing the blocked user.
--     Deleting either user removes the row.
--   user_reports: a report survives the deletion of either user (SET NULL), with a username and crew name snapshot,
--     so an admin can still read a report about a deleted account.
--   uq_user_reports_open: a repeat open report (same reporter, target and crew) is one row. Postgres treats NULL
--     as distinct, so a report whose party was deleted does not collide.
-- Retention: reports are kept 12 months. The purge is a later migration; this one adds no cleanup.
CREATE TABLE IF NOT EXISTS user_blocks (
  blocker_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
CREATE INDEX IF NOT EXISTS idx_user_blocks_blocked ON user_blocks (blocked_id);

CREATE TABLE IF NOT EXISTS user_reports (
  id TEXT PRIMARY KEY,
  reporter_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  reported_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  reporter_username TEXT NOT NULL,
  reported_username TEXT NOT NULL,
  crew_id TEXT REFERENCES crews(id) ON DELETE SET NULL,
  crew_name TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL CHECK (reason IN ('harassment', 'inappropriate', 'spam', 'impersonation', 'safety', 'other')),
  details TEXT NOT NULL DEFAULT '' CHECK (char_length(details) <= 500),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'actioned', 'dismissed')),
  resolution_note TEXT CHECK (resolution_note IS NULL OR char_length(resolution_note) <= 500),
  resolved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_user_reports_status ON user_reports (status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_user_reports_open
  ON user_reports (reporter_id, reported_user_id, crew_id) WHERE status = 'open';

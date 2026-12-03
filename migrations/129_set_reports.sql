-- 129_set_reports.sql
-- Report a problem with a festival set (wrong time, wrong stage, cancelled) through the member reports queue. Additive.
--   festival_id, set_id: the target. SET NULL, so a report outlives a lineup replace or a festival delete.
--   set_label: festival and artist name snapshot, so an admin can still read a report whose set is gone.
--   reason: the check also accepts the three set reasons.
--   uq_user_reports_open_set: a repeat open report of one set by one member is one row.
--   A set report has no reported member, so the member index of migration 125 never matches it.
ALTER TABLE user_reports ADD COLUMN IF NOT EXISTS festival_id TEXT REFERENCES festivals(id) ON DELETE SET NULL;
ALTER TABLE user_reports ADD COLUMN IF NOT EXISTS set_id TEXT REFERENCES festival_sets(id) ON DELETE SET NULL;
ALTER TABLE user_reports ADD COLUMN IF NOT EXISTS set_label TEXT NOT NULL DEFAULT '' CHECK (char_length(set_label) <= 300);

ALTER TABLE user_reports DROP CONSTRAINT IF EXISTS user_reports_reason_check;
ALTER TABLE user_reports ADD CONSTRAINT user_reports_reason_check
  CHECK (reason IN ('harassment', 'inappropriate', 'spam', 'impersonation', 'safety', 'other', 'wrong_time', 'wrong_stage', 'cancelled'));

CREATE UNIQUE INDEX IF NOT EXISTS uq_user_reports_open_set
  ON user_reports (reporter_id, set_id) WHERE status = 'open' AND set_id IS NOT NULL;

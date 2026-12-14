-- 130_festival_archived_at.sql
-- A past festival is archived, not deleted: it leaves the main list but stays readable and read-only for good. Additive.
--   archived_at: set by the auto-archive job (lib/festival-archive.ts) or by an admin. NULL means active.
--     Independent of deleted_at. retention_cleanup() (migrations 060 and 119) keys on deleted_at only,
--     so an archived festival that is not deleted is never purged.
--   archive_exempt: set when an admin unarchives, so the job does not archive the festival again.
ALTER TABLE festivals ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ NULL;
ALTER TABLE festivals ADD COLUMN IF NOT EXISTS archive_exempt BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_festivals_archived_at ON festivals (archived_at) WHERE archived_at IS NOT NULL;

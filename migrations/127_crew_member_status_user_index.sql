-- 127_crew_member_status_user_index.sql
-- crew_member_status is keyed (crew_id, user_id), so a lookup by user_id alone has no usable index.
-- users.hardDelete purges a user's rows with `DELETE ... WHERE user_id = $1` (see 051: the column has no FK),
-- and that scanned the whole table. Measured on 200,000 rows: Seq Scan 13.1 ms -> Index Scan 0.07 ms.
-- Idempotent, no BEGIN/COMMIT. CONCURRENTLY is a statement of its own, so the migration runner runs it outside a transaction.

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_crew_member_status_user_id ON crew_member_status (user_id);

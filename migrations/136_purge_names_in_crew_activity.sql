-- 136_purge_names_in_crew_activity.sql
-- Some crew_activity lines that other members wrote hold a member's name as text ("$12.00 to dana"). The
-- name stayed there after that member's account was purged.
--   * purge_crew_activity(ids) replaces the id, username and display name of the purged users in those lines
--     with 'a crewmate', then deletes the lines the users wrote. users.hardDelete() calls it too.
--   * retention_cleanup() is re-issued from 135 unchanged, except that it calls purge_crew_activity() in
--     place of its crew_activity DELETE, and before it removes the memberships that call reads.
-- Idempotent, no BEGIN/COMMIT, per the repo migration convention.

CREATE OR REPLACE FUNCTION purge_crew_activity(_user_ids TEXT[]) RETURNS void AS $$
  WITH belonged AS (
    -- A member who left has no crew_members row, but their own lines and expenses still tell the crew.
    SELECT crew_id, user_id FROM crew_members WHERE user_id = ANY (_user_ids)
    UNION
    SELECT crew_id, user_id FROM crew_activity WHERE user_id = ANY (_user_ids)
    UNION
    SELECT crew_id, paid_by FROM crew_expenses WHERE paid_by = ANY (_user_ids)
  ),
  names AS (
    SELECT DISTINCT b.crew_id, n.name
    FROM belonged b
    JOIN users u ON u.id = b.user_id
    CROSS JOIN LATERAL (VALUES (u.id), (u.username::text), (u.display_name)) AS n(name)
    -- A name that a remaining member also has can be that member's line, so it stays.
    WHERE NOT EXISTS (
      SELECT 1
      FROM crew_members cm
      JOIN users m ON m.id = cm.user_id
      WHERE cm.crew_id = b.crew_id
        AND cm.user_id <> ALL (_user_ids)
        AND n.name IN (m.id, m.username::text, m.display_name)
    )
  ),
  -- The text around the name, by line type. Keep in step with NAME_IN_DETAIL in lib/db/stores/activity.ts.
  slots AS (
    SELECT
      id,
      crew_id,
      detail,
      CASE
        WHEN type = 'expense-added' THEN substring(detail FROM '^.*\.\d\d \(paid by ')
        WHEN type IN ('owner-changed', 'sos_cleared') THEN ''
        ELSE substring(detail FROM '^.*?\d (?:to|from) ')
      END AS head,
      CASE WHEN type = 'expense-added' THEN ')' ELSE '' END AS tail
    FROM crew_activity
    WHERE crew_id IN (SELECT crew_id FROM names)
      AND type IN (
        'expense-added', 'expense-settled', 'expense_settled', 'settlement-undone',
        'payment-confirmed', 'payment-disputed', 'owner-changed', 'sos_cleared'
      )
  )
  UPDATE crew_activity a
  SET detail = s.head || 'a crewmate' || s.tail
  FROM slots s
  JOIN names n ON n.crew_id = s.crew_id AND s.detail = s.head || n.name || s.tail
  WHERE a.id = s.id;

  DELETE FROM crew_activity WHERE user_id = ANY (_user_ids);
$$ LANGUAGE sql;

CREATE OR REPLACE FUNCTION retention_cleanup() RETURNS void AS $$
BEGIN
  -- Existing: metrics and audit log cleanup
  DELETE FROM metrics_rollups
  WHERE bucket_start < now() - interval '90 days';

  DELETE FROM audit_log
  WHERE created_at < now() - interval '1 year';

  -- notification_log: personal data, keep 90 days (the inbox reads the newest 50).
  -- Keep eventKey rows (once-per-event-per-user send dedup, uq_notification_log_event_key) and the
  -- news types the admin growth report counts over up to 365 days; purging them would allow a re-send.
  -- type is nullable and NULL NOT IN (...) is NULL, so a NULL type is matched explicitly.
  DELETE FROM notification_log
  WHERE created_at < now() - interval '90 days'
    AND data_json->>'eventKey' IS NULL
    AND (type IS NULL OR type NOT IN ('lineup_drop', 'set_times_out', 'days_out', 'wrap_ready', 'crew_reformed'));

  -- News-alert rows (eventKey dedup rows and news types) are kept 365 days, matching privacy.html.
  DELETE FROM notification_log
  WHERE created_at < now() - interval '365 days'
    AND (data_json->>'eventKey' IS NOT NULL
         OR type IN ('lineup_drop', 'set_times_out', 'days_out', 'wrap_ready', 'crew_reformed'));

  -- install_events: anonymous install-prompt counts with a user-agent string; keep 90 days.
  DELETE FROM install_events
  WHERE created_at < now() - interval '90 days';

  -- Purge soft-deleted festivals older than 90 days
  -- Mirror festivals.hardDelete(): child rows under FK RESTRICT
  -- must be deleted before the parent.
  -- Child rows of festival_sets (FK RESTRICT)
  DELETE FROM set_ratings WHERE set_id IN (
    SELECT id FROM festival_sets WHERE festival_id IN (
      SELECT id FROM festivals WHERE deleted_at < now() - interval '90 days'
    )
  );
  DELETE FROM festival_profile_picks WHERE set_id IN (
    SELECT id FROM festival_sets WHERE festival_id IN (
      SELECT id FROM festivals WHERE deleted_at < now() - interval '90 days'
    )
  );
  DELETE FROM festival_profile_notes WHERE set_id IN (
    SELECT id FROM festival_sets WHERE festival_id IN (
      SELECT id FROM festivals WHERE deleted_at < now() - interval '90 days'
    )
  );
  -- Festival child tables
  DELETE FROM festival_sets WHERE festival_id IN (
    SELECT id FROM festivals WHERE deleted_at < now() - interval '90 days'
  );
  DELETE FROM festival_stages WHERE festival_id IN (
    SELECT id FROM festivals WHERE deleted_at < now() - interval '90 days'
  );
  DELETE FROM festival_days WHERE festival_id IN (
    SELECT id FROM festivals WHERE deleted_at < now() - interval '90 days'
  );
  DELETE FROM festival_profiles WHERE festival_id IN (
    SELECT id FROM festivals WHERE deleted_at < now() - interval '90 days'
  );
  DELETE FROM calendar_tokens WHERE festival_id IN (
    SELECT id FROM festivals WHERE deleted_at < now() - interval '90 days'
  );
  DELETE FROM notification_counts WHERE festival_id IN (
    SELECT id FROM festivals WHERE deleted_at < now() - interval '90 days'
  );
  DELETE FROM notification_topic_subs WHERE festival_id IN (
    SELECT id FROM festivals WHERE deleted_at < now() - interval '90 days'
  );
  -- Crew child tables for crews belonging to deleted festivals
  DELETE FROM crew_poll_votes WHERE poll_id IN (
    SELECT id FROM crew_polls WHERE crew_id IN (
      SELECT id FROM crews WHERE festival_id IN (
        SELECT id FROM festivals WHERE deleted_at < now() - interval '90 days'
      )
    )
  );
  DELETE FROM crew_polls WHERE crew_id IN (
    SELECT id FROM crews WHERE festival_id IN (
      SELECT id FROM festivals WHERE deleted_at < now() - interval '90 days'
    )
  );
  DELETE FROM crew_meeting_points WHERE crew_id IN (
    SELECT id FROM crews WHERE festival_id IN (
      SELECT id FROM festivals WHERE deleted_at < now() - interval '90 days'
    )
  );
  DELETE FROM crew_expenses WHERE crew_id IN (
    SELECT id FROM crews WHERE festival_id IN (
      SELECT id FROM festivals WHERE deleted_at < now() - interval '90 days'
    )
  );
  DELETE FROM crew_activity WHERE crew_id IN (
    SELECT id FROM crews WHERE festival_id IN (
      SELECT id FROM festivals WHERE deleted_at < now() - interval '90 days'
    )
  );
  DELETE FROM crew_members WHERE crew_id IN (
    SELECT id FROM crews WHERE festival_id IN (
      SELECT id FROM festivals WHERE deleted_at < now() - interval '90 days'
    )
  );
  DELETE FROM crews WHERE festival_id IN (
    SELECT id FROM festivals WHERE deleted_at < now() - interval '90 days'
  );
  -- Finally delete the festival rows themselves
  DELETE FROM festivals WHERE deleted_at < now() - interval '90 days';

  -- Purge soft-deleted users older than 30 days
  -- Mirror users.hardDelete(): all child rows under FK RESTRICT
  DELETE FROM set_ratings WHERE user_id IN (
    SELECT id FROM users WHERE deleted_at < now() - interval '30 days'
  );
  DELETE FROM notification_topic_subs WHERE user_id IN (
    SELECT id FROM users WHERE deleted_at < now() - interval '30 days'
  );
  DELETE FROM notification_preferences WHERE user_id IN (
    SELECT id FROM users WHERE deleted_at < now() - interval '30 days'
  );
  DELETE FROM notification_log WHERE user_id IN (
    SELECT id FROM users WHERE deleted_at < now() - interval '30 days'
  );
  DELETE FROM notification_counts WHERE user_id IN (
    SELECT id FROM users WHERE deleted_at < now() - interval '30 days'
  );
  DELETE FROM device_tokens WHERE user_id IN (
    SELECT id FROM users WHERE deleted_at < now() - interval '30 days'
  );
  DELETE FROM calendar_tokens WHERE user_id IN (
    SELECT id FROM users WHERE deleted_at < now() - interval '30 days'
  );
  DELETE FROM festival_profiles WHERE user_id IN (
    SELECT id FROM users WHERE deleted_at < now() - interval '30 days'
  );
  DELETE FROM crew_poll_votes WHERE user_id IN (
    SELECT id FROM users WHERE deleted_at < now() - interval '30 days'
  );
  DELETE FROM crew_polls WHERE created_by IN (
    SELECT id FROM users WHERE deleted_at < now() - interval '30 days'
  );
  DELETE FROM crew_meeting_points WHERE created_by IN (
    SELECT id FROM users WHERE deleted_at < now() - interval '30 days'
  );
  -- Before the DELETE FROM crew_members and the paid_by UPDATE below: it reads both to find the crews.
  PERFORM purge_crew_activity(ARRAY(
    SELECT id FROM users WHERE deleted_at < now() - interval '30 days'
  ));
  DELETE FROM crew_members WHERE user_id IN (
    SELECT id FROM users WHERE deleted_at < now() - interval '30 days'
  );
  DELETE FROM crew_member_status WHERE user_id IN (
    SELECT id FROM users WHERE deleted_at < now() - interval '30 days'
  );
  DELETE FROM crew_packing_items WHERE created_by IN (
    SELECT id FROM users WHERE deleted_at < now() - interval '30 days'
  );
  DELETE FROM crew_ride_offers WHERE created_by IN (
    SELECT id FROM users WHERE deleted_at < now() - interval '30 days'
  );
  UPDATE crew_expenses SET paid_by = 'deleted-user' WHERE paid_by IN (
    SELECT id FROM users WHERE deleted_at < now() - interval '30 days'
  );
  DELETE FROM login_failures WHERE user_id IN (
    SELECT id FROM users WHERE deleted_at < now() - interval '30 days'
  );
  DELETE FROM email_verification_tokens WHERE user_id IN (
    SELECT id FROM users WHERE deleted_at < now() - interval '30 days'
  );
  DELETE FROM password_reset_tokens WHERE user_id IN (
    SELECT id FROM users WHERE deleted_at < now() - interval '30 days'
  );
  DELETE FROM refresh_tokens WHERE user_id IN (
    SELECT id FROM users WHERE deleted_at < now() - interval '30 days'
  );
  DELETE FROM user_sessions WHERE user_id IN (
    SELECT id FROM users WHERE deleted_at < now() - interval '30 days'
  );
  DELETE FROM user_roles WHERE user_id IN (
    SELECT id FROM users WHERE deleted_at < now() - interval '30 days'
  );

  -- Crews created by a purged user (crews.created_by is ON DELETE RESTRICT since
  -- migration 031). Transfer ownership to the longest-standing member who is NOT
  -- also being purged in this batch; delete the crew only if no such member
  -- exists. Without this the DELETE FROM users below aborts on the FK.
  DECLARE
    _crew_id TEXT;
    _heir TEXT;
  BEGIN
    FOR _crew_id IN
      SELECT id FROM crews WHERE created_by IN (
        SELECT id FROM users WHERE deleted_at < now() - interval '30 days'
      )
    LOOP
      SELECT user_id INTO _heir
      FROM crew_members
      WHERE crew_id = _crew_id
        AND user_id NOT IN (
          SELECT id FROM users WHERE deleted_at < now() - interval '30 days'
        )
      ORDER BY joined_at ASC
      LIMIT 1;

      IF _heir IS NOT NULL THEN
        UPDATE crews SET
          created_by = _heir,
          reformed_from = CASE WHEN EXISTS (
            SELECT 1 FROM crews mine
            WHERE mine.created_by = _heir
              AND mine.festival_id = crews.festival_id
              AND mine.reformed_from = crews.reformed_from
          ) THEN NULL ELSE reformed_from END,
          updated_at = NOW()
        WHERE id = _crew_id;
        UPDATE crew_members SET role = 'owner' WHERE crew_id = _crew_id AND user_id = _heir;
      ELSE
        DELETE FROM crews WHERE id = _crew_id;
      END IF;
    END LOOP;
  END;

  -- Finally delete the user rows themselves
  DELETE FROM users WHERE deleted_at < now() - interval '30 days';
END;
$$ LANGUAGE plpgsql;

-- A deleted job stays as a hidden row, so that a later alert or board check
-- recognises it and does not bring it back.
ALTER TABLE job_feed_jobs ADD COLUMN deleted_at TEXT;

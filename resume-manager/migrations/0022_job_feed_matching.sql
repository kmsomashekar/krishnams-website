-- Job Feed matching: the candidate background that jobs are scored against,
-- and one active search profile per user.
ALTER TABLE job_search_profiles ADD COLUMN candidate_json TEXT NOT NULL DEFAULT '{}';
CREATE UNIQUE INDEX IF NOT EXISTS idx_job_search_profiles_active_user
  ON job_search_profiles(user_id) WHERE is_active = 1;

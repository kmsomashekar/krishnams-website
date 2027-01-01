-- Job Feed Phase 2: a private forwarding address for job alert emails and the
-- employer career boards a user follows.
CREATE TABLE IF NOT EXISTS job_feed_mailboxes (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE,
  confirm_code TEXT,
  confirm_url TEXT,
  last_received_at TEXT,
  last_result TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS job_feed_boards (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL CHECK(provider IN ('greenhouse','lever','ashby','smartrecruiters')),
  slug TEXT NOT NULL,
  company_name TEXT NOT NULL,
  last_checked_at TEXT,
  last_result TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(user_id, provider, slug)
);

CREATE TABLE identity_verifications (
  user_id TEXT PRIMARY KEY,
  method TEXT NOT NULL,
  environment TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  workflow_id TEXT NOT NULL,
  provider_session TEXT,
  reference TEXT NOT NULL,
  dob_fingerprint TEXT NOT NULL,
  attempt_day TEXT NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

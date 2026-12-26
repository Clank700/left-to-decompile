-- All timestamps are unix seconds. Every index adds one written row per indexed
-- write (D1 free plan: 100k rows written/day), so add indexes sparingly.

CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  github_id INTEGER NOT NULL UNIQUE,
  login TEXT NOT NULL,
  avatar_url TEXT,
  created_at INTEGER NOT NULL,
  suspended INTEGER NOT NULL DEFAULT 0,
  public_profile INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE sessions (
  hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  gh_token_enc TEXT
) WITHOUT ROWID;

CREATE TABLE tokens (
  id INTEGER PRIMARY KEY,
  hash TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('agent','sync')),
  user_id INTEGER NOT NULL,
  project_id INTEGER,
  label TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER
);

CREATE TABLE projects (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  summary TEXT NOT NULL,
  repo_id INTEGER NOT NULL,
  repo_full_name TEXT NOT NULL,
  default_branch TEXT NOT NULL,
  target TEXT NOT NULL,
  platform TEXT NOT NULL,
  arch TEXT NOT NULL,
  compiler TEXT NOT NULL,
  maintainer_id INTEGER NOT NULL,
  terms_version TEXT NOT NULL,
  terms_accepted_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','pending','approved','rejected','suspended')),
  legal_basis TEXT CHECK (legal_basis IN ('original','open_licensed','authorized')),
  review_note TEXT,
  paused INTEGER NOT NULL DEFAULT 0,
  lock_unit INTEGER NOT NULL DEFAULT 0,
  max_active_tasks INTEGER NOT NULL DEFAULT 50,
  instructions_revision TEXT,
  last_revision TEXT,
  sync_revision TEXT,               -- newest report seen; older chunks are ignored
  sync_committed_at INTEGER,
  last_sync_at INTEGER,
  stats_json TEXT,
  quota_day TEXT,                   -- daily cap on synced functions
  quota_used INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  UNIQUE (repo_id, target)
);

CREATE TABLE tasks (
  project_id INTEGER NOT NULL,
  fid TEXT NOT NULL,
  unit TEXT NOT NULL,
  size INTEGER NOT NULL,
  base_tier INTEGER NOT NULL,
  tier INTEGER NOT NULL,            -- effective tier (override or base + failures)
  tier_override INTEGER,
  tier_version INTEGER NOT NULL,
  fingerprint TEXT NOT NULL,        -- changes when the target function changes
  state TEXT NOT NULL CHECK (state IN ('open','submitted','matched','excluded','removed')),
  claim_id TEXT,                    -- lock holds only while that claim is unexpired
  fails INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (project_id, fid)
) WITHOUT ROWID;
CREATE INDEX tasks_open ON tasks (project_id, tier, size) WHERE state = 'open';
CREATE INDEX tasks_claim ON tasks (claim_id) WHERE claim_id IS NOT NULL;

CREATE TABLE claims (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  project_id INTEGER NOT NULL,
  model TEXT,
  effort TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  hard_expires_at INTEGER NOT NULL,
  heartbeat_at INTEGER
);
CREATE INDEX claims_user ON claims (user_id, created_at);
CREATE INDEX claims_project ON claims (project_id, expires_at);

CREATE TABLE submissions (
  id INTEGER PRIMARY KEY,
  project_id INTEGER NOT NULL,
  fid TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  claim_id TEXT NOT NULL,
  size INTEGER NOT NULL,
  tier INTEGER NOT NULL,
  tier_version INTEGER NOT NULL,
  pr_number INTEGER,
  status TEXT NOT NULL CHECK (status IN ('reported','verified','accepted','rejected','expired')),
  verification TEXT NOT NULL DEFAULT 'none' CHECK (verification IN ('none','maintainer','ci')),
  accepted_via TEXT CHECK (accepted_via IN ('pr','maintainer')),
  self_accepted INTEGER NOT NULL DEFAULT 0,
  base_revision TEXT,               -- last synced revision where it was still unmatched
  match_revision TEXT,              -- first revision reported as matched
  superseded INTEGER NOT NULL DEFAULT 0, -- accepted credit whose function later regressed
  model TEXT,
  effort TEXT,
  duration_s INTEGER,
  tokens_in INTEGER,
  tokens_out INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  accepted_at INTEGER
);
-- One live submission per version of a function: the duplicate-attribution guard.
CREATE UNIQUE INDEX submissions_live ON submissions (project_id, fid, fingerprint)
  WHERE status IN ('reported','verified','accepted') AND superseded = 0;
CREATE INDEX submissions_open ON submissions (updated_at) WHERE status IN ('reported','verified');
CREATE INDEX submissions_status ON submissions (project_id, status);
CREATE INDEX submissions_user ON submissions (user_id, status);

-- Structured outcome history. No free text, code or transcripts by design.
CREATE TABLE attempts (
  id INTEGER PRIMARY KEY,
  project_id INTEGER NOT NULL,
  fid TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  fingerprint TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('matched','failed','released')),
  reason TEXT,
  tier INTEGER NOT NULL,
  model TEXT,
  effort TEXT,
  duration_s INTEGER,
  tokens_in INTEGER,
  tokens_out INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX attempts_task ON attempts (project_id, fid, user_id);

CREATE TABLE snapshots (
  project_id INTEGER NOT NULL,
  day TEXT NOT NULL,
  total_count INTEGER NOT NULL,
  total_bytes INTEGER NOT NULL,
  matched_count INTEGER NOT NULL,
  matched_bytes INTEGER NOT NULL,
  PRIMARY KEY (project_id, day)
) WITHOUT ROWID;

CREATE TABLE audit (
  id INTEGER PRIMARY KEY,
  actor_id INTEGER,
  action TEXT NOT NULL,
  subject TEXT NOT NULL,
  at INTEGER NOT NULL
);

CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
INSERT INTO settings (key, value) VALUES ('intake', 'open');

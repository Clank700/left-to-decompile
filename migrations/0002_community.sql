-- Follows, marathons, project art and the agent/breakthrough facts behind new stats.

ALTER TABLE projects ADD COLUMN franchise TEXT;
ALTER TABLE projects ADD COLUMN marathon_ready INTEGER NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN art_cover TEXT;   -- file extension in the latest sync, if any
ALTER TABLE projects ADD COLUMN art_banner TEXT;
ALTER TABLE projects ADD COLUMN art_json TEXT;    -- what an admin approved: {revision, cover, banner}

ALTER TABLE claims ADD COLUMN agent TEXT;
ALTER TABLE claims ADD COLUMN marathon_id INTEGER;
ALTER TABLE submissions ADD COLUMN agent TEXT;
ALTER TABLE submissions ADD COLUMN marathon_id INTEGER;
ALTER TABLE submissions ADD COLUMN breakthrough INTEGER NOT NULL DEFAULT 0;
ALTER TABLE attempts ADD COLUMN agent TEXT;

CREATE INDEX claims_expiry ON claims (expires_at); -- so live counts never scan old leases
CREATE INDEX claims_marathon ON claims (marathon_id) WHERE marathon_id IS NOT NULL;
CREATE INDEX submissions_marathon ON submissions (marathon_id) WHERE marathon_id IS NOT NULL;
CREATE INDEX submissions_accepted ON submissions (accepted_at) WHERE status = 'accepted';

CREATE TABLE follows (
  user_id INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('project','console','franchise')),
  value TEXT NOT NULL,
  PRIMARY KEY (user_id, kind, value)
) WITHOUT ROWID;

CREATE TABLE marathons (
  id INTEGER PRIMARY KEY,
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  vote_closes_at INTEGER NOT NULL,
  winner_project_id INTEGER,
  start_stats TEXT,
  end_stats TEXT,
  cancelled INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE marathon_votes (
  marathon_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  project_id INTEGER NOT NULL,
  voted_at INTEGER NOT NULL,
  PRIMARY KEY (marathon_id, user_id)
) WITHOUT ROWID;

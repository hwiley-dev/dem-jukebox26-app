CREATE TABLE IF NOT EXISTS tracks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  submitter TEXT NOT NULL DEFAULT 'anon',
  created_at_ms INTEGER NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
);

CREATE TABLE IF NOT EXISTS votes (
  track_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  value INTEGER NOT NULL CHECK (value IN (-1, 1)),
  updated_at_ms INTEGER NOT NULL,
  PRIMARY KEY (track_id, session_id),
  FOREIGN KEY (track_id) REFERENCES tracks(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS sessions (
  session_id TEXT PRIMARY KEY,
  last_submit_at_ms INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS queue_state (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  now_playing_id TEXT,
  updated_at_ms INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (now_playing_id) REFERENCES tracks(id)
);

INSERT OR IGNORE INTO queue_state (singleton, now_playing_id, updated_at_ms)
VALUES (1, NULL, 0);

CREATE INDEX IF NOT EXISTS idx_tracks_active_created
  ON tracks (is_active, created_at_ms);

CREATE INDEX IF NOT EXISTS idx_votes_track
  ON votes (track_id);

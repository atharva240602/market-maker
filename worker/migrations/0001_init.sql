CREATE TABLE rounds (
  id          TEXT PRIMARY KEY,
  scenario    TEXT NOT NULL,
  seed        INTEGER NOT NULL,
  benchmark   REAL NOT NULL,            -- net P&L of the benchmark bot on this seed
  started_at  INTEGER NOT NULL,         -- ms since epoch
  finished_at INTEGER,                  -- NULL until a verified result is stored
  nickname    TEXT,
  commands    TEXT,                     -- JSON; with the seed, reproduces the round exactly
  net         REAL,
  edge        REAL,                     -- net - benchmark; what the leaderboard ranks
  fills       INTEGER,
  checksum    INTEGER
) STRICT;

CREATE INDEX rounds_board  ON rounds (scenario, edge DESC) WHERE finished_at IS NOT NULL;
CREATE INDEX rounds_open   ON rounds (started_at) WHERE finished_at IS NULL;

CREATE TABLE rate (
  key    TEXT NOT NULL,                 -- action and salted hash of the caller's address
  window INTEGER NOT NULL,
  hits   INTEGER NOT NULL,
  PRIMARY KEY (key, window)
) STRICT, WITHOUT ROWID;

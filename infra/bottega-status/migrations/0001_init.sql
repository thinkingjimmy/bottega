-- [INPUT]: The first deployment of the status page.
-- [OUTPUT]: The lock of the check, the state and counts of each service, and the interruptions.
-- [POS]: The whole schema of the D1 database bottega-status.
-- [PROTOCOL]: Update this header when making changes.

-- Times are milliseconds since 1970.

-- One run at a time, and one for each minute. `until` frees the lock of a run that died.
CREATE TABLE run_lock (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  minute INTEGER NOT NULL,
  until INTEGER NOT NULL
) STRICT;
INSERT INTO run_lock (id, minute, until) VALUES (1, 0, 0);

-- The last check of each service. `recent` holds up to five readings and their times, the newest last:
-- 0 good, 1 slow, 2 failed. A few missed minutes do not break the row; a long gap starts it again.
CREATE TABLE services (
  id TEXT PRIMARY KEY,
  checked_at INTEGER NOT NULL,
  recent TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('ok', 'slow', 'down'))
) STRICT;

-- How many checks ran on a UTC day, and how many of them failed during an interruption. A day
-- without a row was not checked.
CREATE TABLE days (
  service TEXT NOT NULL,
  day INTEGER NOT NULL,
  checks INTEGER NOT NULL,
  failed INTEGER NOT NULL,
  PRIMARY KEY (service, day)
) STRICT;

-- One interruption (`down`) or one slow time, from its first bad minute to its first better one.
-- The owner hears of each `down`; told_* say which mail has left.
CREATE TABLE incidents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  service TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('slow', 'down')),
  reason TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  told_start INTEGER,
  told_end INTEGER
) STRICT;
CREATE UNIQUE INDEX incidents_open ON incidents (service) WHERE ended_at IS NULL;
CREATE INDEX incidents_ended ON incidents (ended_at);

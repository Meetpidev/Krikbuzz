-- Krikbuzz Live — Neon PostgreSQL Schema
-- Run this migration against your Neon database when deploying with DATABASE_URL.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  series TEXT NOT NULL,
  venue TEXT NOT NULL,
  format TEXT NOT NULL,
  max_overs INTEGER NOT NULL CHECK (max_overs > 0),
  status TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('live', 'innings_break', 'completed')),
  teams_json JSONB NOT NULL,
  toss TEXT NOT NULL,
  next_seq INTEGER NOT NULL DEFAULT 1,
  current_loop INTEGER NOT NULL DEFAULT 1,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS balls (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  loop_number INTEGER NOT NULL DEFAULT 1,
  innings SMALLINT NOT NULL CHECK (innings IN (1, 2)),
  over_num INTEGER NOT NULL CHECK (over_num >= 1),
  ball_in_over SMALLINT NOT NULL CHECK (ball_in_over >= 0 AND ball_in_over <= 6),
  legal_ball_index INTEGER NOT NULL CHECK (legal_ball_index >= 0),
  batter TEXT NOT NULL,
  non_striker TEXT NOT NULL,
  bowler TEXT NOT NULL,
  runs_off_bat SMALLINT NOT NULL DEFAULT 0,
  extra_runs SMALLINT NOT NULL DEFAULT 0,
  total_runs SMALLINT NOT NULL DEFAULT 0,
  extra_type TEXT CHECK (extra_type IN ('WD', 'NB', 'B', 'LB') OR extra_type IS NULL),
  is_legal BOOLEAN NOT NULL DEFAULT TRUE,
  is_wicket BOOLEAN NOT NULL DEFAULT FALSE,
  wicket_type TEXT CHECK (wicket_type IN ('bowled', 'caught', 'lbw', 'run_out', 'stumped') OR wicket_type IS NULL),
  dismissed_batter TEXT,
  fielder TEXT,
  commentary TEXT,
  commentary_status TEXT NOT NULL DEFAULT 'pending' CHECK (commentary_status IN ('pending', 'ready', 'error')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (match_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls (match_id, seq);
CREATE INDEX IF NOT EXISTS idx_balls_match_loop_innings ON balls (match_id, loop_number, innings, over_num);

CREATE TABLE IF NOT EXISTS predictions (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  loop_number INTEGER NOT NULL DEFAULT 1,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_name TEXT NOT NULL,
  innings SMALLINT NOT NULL CHECK (innings IN (1, 2)),
  over_num INTEGER NOT NULL CHECK (over_num >= 1),
  bucket TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'scored')),
  actual_runs INTEGER,
  actual_bucket TEXT CHECK (actual_bucket IN ('0-5', '6-10', '11+') OR actual_bucket IS NULL),
  points SMALLINT,
  outcome TEXT CHECK (outcome IN ('exact', 'adjacent', 'miss') OR outcome IS NULL),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  scored_at TIMESTAMPTZ,
  UNIQUE (match_id, loop_number, user_id, innings, over_num)
);

CREATE INDEX IF NOT EXISTS idx_predictions_match_lookup ON predictions (match_id, loop_number, innings, over_num);

CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_name TEXT NOT NULL,
  user_role TEXT NOT NULL CHECK (user_role IN ('fan', 'admin')),
  text TEXT NOT NULL CHECK (char_length(text) <= 300),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_match_created ON chat_messages (match_id, created_at DESC);

CREATE TABLE IF NOT EXISTS innings_summaries (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  loop_number INTEGER NOT NULL DEFAULT 1,
  innings SMALLINT NOT NULL CHECK (innings IN (1, 2)),
  batting_team_code TEXT NOT NULL,
  score_line TEXT NOT NULL,
  headline TEXT NOT NULL,
  highlights JSONB NOT NULL,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (match_id, loop_number, innings)
);

-- The learning app (ADR 0002–0005): sources recorded from reels, cards cut
-- from them, and every review, scheduled with FSRS (ts-fsrs, FSRS-7).
--
-- Audio files live in LEARN_DIR, not in the database; the rows hold their
-- names. Everything belongs to one user and goes when the user goes.

-- A recording of one reel, converted to AAC (sources/<file>). Kept so a
-- card's range can be cut again.
CREATE TABLE learn_sources (
  id          UUID        PRIMARY KEY,
  user_id     UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  title       TEXT        NOT NULL,
  -- The reel and who made it: the audio is theirs
  reel_url    TEXT,
  creator     TEXT,
  audio_file  TEXT        NOT NULL,
  duration_ms INTEGER     NOT NULL CHECK (duration_ms > 0),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX learn_sources_user_id_idx ON learn_sources (user_id, created_at);

CREATE TABLE learn_cards (
  id              UUID             PRIMARY KEY,
  user_id         UUID             NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  language        TEXT             NOT NULL DEFAULT 'darija' CHECK (language IN ('darija')),
  -- Darija in Arabizi (ADR 0005)
  front           TEXT             NOT NULL,
  -- English meaning
  back            TEXT             NOT NULL,
  usage           TEXT,
  example         TEXT,
  -- A card outlives its source: the clip is its own file
  source_id       UUID             REFERENCES learn_sources (id) ON DELETE SET NULL,
  start_ms        INTEGER          NOT NULL CHECK (start_ms >= 0),
  end_ms          INTEGER          NOT NULL,
  -- clips/<file>; a new name on every re-cut, so browsers may cache a clip for good
  clip_file       TEXT             NOT NULL,
  -- FSRS-7 card state as ts-fsrs 6 hands it out (DefaultScheduler)
  due             TIMESTAMPTZ      NOT NULL,
  stability       DOUBLE PRECISION NOT NULL,
  stability_fast  DOUBLE PRECISION NOT NULL,
  difficulty      DOUBLE PRECISION NOT NULL,
  fsrs_state      SMALLINT         NOT NULL,
  schedule_status TEXT             NOT NULL,
  scheduled_days  DOUBLE PRECISION NOT NULL,
  learning_step   INTEGER          NOT NULL,
  reps            INTEGER          NOT NULL,
  lapses          INTEGER          NOT NULL,
  last_review_at  TIMESTAMPTZ,
  created_at      TIMESTAMPTZ      NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ      NOT NULL DEFAULT now(),
  CONSTRAINT learn_cards_clip_length CHECK (end_ms - start_ms BETWEEN 200 AND 15000)
);

-- The review queue: a user's cards by due date
CREATE INDEX learn_cards_user_due_idx ON learn_cards (user_id, due);
CREATE INDEX learn_cards_source_id_idx ON learn_cards (source_id);

-- Every rating with the card state before and after: enough to fit FSRS
-- parameters to the user later or to move to another scheduler (ADR 0003)
CREATE TABLE learn_reviews (
  id           BIGSERIAL   PRIMARY KEY,
  card_id      UUID        NOT NULL REFERENCES learn_cards (id) ON DELETE CASCADE,
  -- 1 Again, 2 Hard, 3 Good, 4 Easy
  rating       SMALLINT    NOT NULL CHECK (rating BETWEEN 1 AND 4),
  reviewed_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- The card's first review; counts against the new cards per day
  was_new      BOOLEAN     NOT NULL,
  state_before JSONB       NOT NULL,
  state_after  JSONB       NOT NULL
);

CREATE INDEX learn_reviews_card_id_idx ON learn_reviews (card_id);
CREATE INDEX learn_reviews_reviewed_at_idx ON learn_reviews (reviewed_at);

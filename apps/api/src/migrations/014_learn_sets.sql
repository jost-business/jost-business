-- Cards belong to a language set, not to an account; what an account has
-- learned is its own (ADR 0013). A set is a language: there is no sets
-- table, the languages are a catalog in code (LEARN_LANGUAGES) and this CHECK.
-- Runs in one transaction, like every migration.

-- Who learns which set. The admin edits every set but learns only in the
-- sets they are assigned to.
CREATE TABLE learn_set_members (
  user_id     UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  language    TEXT        NOT NULL CHECK (language IN ('darija')),
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- NULL: assigned by this migration
  assigned_by UUID        REFERENCES users (id) ON DELETE SET NULL,
  PRIMARY KEY (user_id, language)
);

-- An account's FSRS state of a card. A card without a row is new to them.
CREATE TABLE learn_progress (
  user_id         UUID             NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  card_id         UUID             NOT NULL REFERENCES learn_cards (id) ON DELETE CASCADE,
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
  updated_at      TIMESTAMPTZ      NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, card_id)
);

-- The review queue: an account's cards by due date
CREATE INDEX learn_progress_user_due_idx ON learn_progress (user_id, due);
CREATE INDEX learn_progress_card_id_idx ON learn_progress (card_id);

-- What the owner learned stays theirs, due dates unchanged. Cards never
-- rated get no row: they are new, as they were.
INSERT INTO learn_progress (user_id, card_id, due, stability, stability_fast, difficulty, fsrs_state, schedule_status,
                            scheduled_days, learning_step, reps, lapses, last_review_at, updated_at)
SELECT user_id, id, due, stability, stability_fast, difficulty, fsrs_state, schedule_status,
       scheduled_days, learning_step, reps, lapses, last_review_at, updated_at
FROM learn_cards
WHERE fsrs_state <> 0 OR reps > 0;

-- Whoever made cards so far learns them: they become members of Darija
INSERT INTO learn_set_members (user_id, language)
SELECT user_id, 'darija' FROM learn_cards
UNION
SELECT user_id, 'darija' FROM learn_sources;

-- Every rating names who rated
ALTER TABLE learn_reviews ADD COLUMN user_id UUID REFERENCES users (id) ON DELETE CASCADE;
UPDATE learn_reviews r SET user_id = c.user_id FROM learn_cards c WHERE c.id = r.card_id;
ALTER TABLE learn_reviews ALTER COLUMN user_id SET NOT NULL;
CREATE INDEX learn_reviews_user_reviewed_at_idx ON learn_reviews (user_id, reviewed_at);

-- Recordings belong to a set too: the cards cut from one are in its language
ALTER TABLE learn_sources ADD COLUMN language TEXT NOT NULL DEFAULT 'darija' CHECK (language IN ('darija'));
ALTER TABLE learn_sources ALTER COLUMN language DROP DEFAULT;
DROP INDEX learn_sources_user_id_idx;
ALTER TABLE learn_sources DROP COLUMN user_id;
CREATE INDEX learn_sources_language_idx ON learn_sources (language, created_at);

-- Cards lose their owner and their FSRS state (now in learn_progress)
ALTER TABLE learn_cards ALTER COLUMN language DROP DEFAULT;
DROP INDEX learn_cards_user_due_idx;
ALTER TABLE learn_cards
  DROP COLUMN user_id,
  DROP COLUMN due,
  DROP COLUMN stability,
  DROP COLUMN stability_fast,
  DROP COLUMN difficulty,
  DROP COLUMN fsrs_state,
  DROP COLUMN schedule_status,
  DROP COLUMN scheduled_days,
  DROP COLUMN learning_step,
  DROP COLUMN reps,
  DROP COLUMN lapses,
  DROP COLUMN last_review_at;
CREATE INDEX learn_cards_language_idx ON learn_cards (language, created_at);

-- Visitors no longer browse a shared account's cards (ADR 0013 supersedes 0011)
DROP INDEX users_one_learn_public_idx;
ALTER TABLE users DROP COLUMN learn_public;

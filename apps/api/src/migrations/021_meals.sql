-- The Meals app (docs/meals/spec.md, ADR 0021): a photo becomes estimates of
-- two models, the user confirms foods and grams, the food table calculates.

-- Who has the app: granted by an admin on the admin page, like Learn SRS
CREATE TABLE meal_users (
  user_id    UUID        PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  granted_by UUID        REFERENCES users (id) ON DELETE SET NULL
);

-- The Swiss Food Composition Database, imported by the import-foods CLI.
-- nutrients: nutrient key -> amount per 100 g; a value the table does not have
-- is absent, so nothing mistakes it for 0
CREATE TABLE foods (
  id        INTEGER PRIMARY KEY,
  name      TEXT    NOT NULL,
  synonyms  TEXT    NOT NULL DEFAULT '',
  category  TEXT    NOT NULL DEFAULT '',
  nutrients JSONB   NOT NULL,
  source    TEXT    NOT NULL,
  -- False once a later version of the table no longer has it: not offered
  -- any more, but estimates that point to it still show it
  current   BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE meals (
  id           UUID        PRIMARY KEY,
  owner_id     UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  eaten_at     TIMESTAMPTZ NOT NULL,
  -- The day where it was eaten: the server does not know the time zone
  eaten_on     DATE        NOT NULL,
  hint         TEXT,
  photo_file   TEXT        NOT NULL,
  confirmed_at TIMESTAMPTZ,
  weighed      BOOLEAN     NOT NULL DEFAULT false,
  -- The estimate the user started from: whoever corrects a suggestion stays
  -- close to it, so comparing the models has to know which one it was
  filled_from  TEXT,
  -- Goes up with every confirmation: a device that started from an older one is told
  version      INTEGER     NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX meals_owner_day_idx ON meals (owner_id, eaten_on);

-- One model's answer for a meal, and the background job that gets it
CREATE TABLE meal_estimates (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  meal_id        UUID        NOT NULL REFERENCES meals (id) ON DELETE CASCADE,
  estimator      TEXT        NOT NULL,
  -- Its place in the setting when the photo came in; the first one done is the suggestion
  position       INTEGER     NOT NULL,
  status         TEXT        NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
  model          TEXT        NOT NULL,
  prompt_version TEXT,
  attempts       INTEGER     NOT NULL DEFAULT 0,
  queued_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  duration_ms    INTEGER,
  cost_usd       NUMERIC(10, 6),
  -- As the model sent it, to look into and to measure other prompts against
  raw_answer     TEXT,
  -- [{ name, grams, foodId, alternativeIds }]
  foods          JSONB       NOT NULL DEFAULT '[]',
  error          TEXT,
  UNIQUE (meal_id, estimator)
);
CREATE INDEX meal_estimates_queue_idx ON meal_estimates (estimator, queued_at) WHERE status = 'queued';

-- What the user confirmed. The values are kept as they were: a later version
-- of the food table does not change old days
CREATE TABLE meal_items (
  meal_id         UUID    NOT NULL REFERENCES meals (id) ON DELETE CASCADE,
  position        INTEGER NOT NULL,
  food_id         INTEGER REFERENCES foods (id) ON DELETE SET NULL,
  name            TEXT    NOT NULL,
  grams           INTEGER NOT NULL CHECK (grams > 0),
  nutrients       JSONB   NOT NULL,
  suggested_name  TEXT,
  suggested_grams INTEGER,
  PRIMARY KEY (meal_id, position)
);

-- Calories a day not to go over, from a day on; null ends the goal
CREATE TABLE meal_goals (
  user_id   UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  starts_on DATE NOT NULL,
  kcal      INTEGER CHECK (kcal > 0),
  PRIMARY KEY (user_id, starts_on)
);

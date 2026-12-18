-- Word wishes, recorded on the phone by a speaker of the set (ADR 0014).

-- Who speaks which set: may record its wishes, nothing else. A speaker need
-- not learn the set.
CREATE TABLE learn_set_speakers (
  user_id     UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  language    TEXT        NOT NULL CHECK (language IN ('darija', 'german')),
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  assigned_by UUID        REFERENCES users (id) ON DELETE SET NULL,
  PRIMARY KEY (user_id, language)
);

-- A word a learner wants, by its English meaning, until a speaker records
-- it: then it becomes a card and the wish goes.
CREATE TABLE learn_word_wishes (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  language   TEXT        NOT NULL CHECK (language IN ('darija', 'german')),
  meaning    TEXT        NOT NULL CHECK (btrim(meaning) <> ''),
  wished_by  UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One open wish per meaning and set, decided by the database, so two
-- learners asking at once cannot both get theirs in
CREATE UNIQUE INDEX learn_word_wishes_meaning_idx ON learn_word_wishes (language, lower(btrim(meaning)));
CREATE INDEX learn_word_wishes_language_created_idx ON learn_word_wishes (language, created_at);
CREATE INDEX learn_word_wishes_wished_by_idx ON learn_word_wishes (wished_by);

-- The labels the card will get
CREATE TABLE learn_wish_labels (
  wish_id  UUID    NOT NULL REFERENCES learn_word_wishes (id) ON DELETE CASCADE,
  label_id INTEGER NOT NULL REFERENCES learn_labels (id) ON DELETE CASCADE,
  PRIMARY KEY (wish_id, label_id)
);
CREATE INDEX learn_wish_labels_label_idx ON learn_wish_labels (label_id);

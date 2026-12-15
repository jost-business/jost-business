-- Labels group recordings by topic, like labels in Gmail (ADR 0009). A card
-- has the labels of its recording. The app has one user, so labels belong to
-- nobody in particular; the login still guards them.
CREATE TABLE learn_labels (
  -- A small number: it shows in URLs (/learn/?labels=2,5) and stays when the label is renamed
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 40),
  -- A name from a fixed palette, not a hex value: the app picks colours that read well
  color TEXT NOT NULL CHECK (color IN ('mint', 'coral', 'sand', 'sky', 'petrol', 'olive', 'rose', 'plum', 'slate', 'amber')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- "Food" and "food" are the same label
CREATE UNIQUE INDEX learn_labels_name_key ON learn_labels (lower(btrim(name)));

CREATE TABLE learn_source_labels (
  source_id UUID NOT NULL REFERENCES learn_sources (id) ON DELETE CASCADE,
  label_id INTEGER NOT NULL REFERENCES learn_labels (id) ON DELETE CASCADE,
  PRIMARY KEY (source_id, label_id)
);

-- Filtering by label goes from the label to its recordings
CREATE INDEX learn_source_labels_label_idx ON learn_source_labels (label_id);

-- The topics agreed with the user (2026-12-15); they can be renamed, recoloured or deleted in the app
INSERT INTO learn_labels (name, color) VALUES
  ('Greetings & manners', 'mint'),
  ('Shopping & souk', 'coral'),
  ('Food & drink', 'sand'),
  ('Getting around', 'sky'),
  ('Numbers, time & money', 'petrol'),
  ('Home & household', 'olive'),
  ('People & family', 'rose'),
  ('Reactions & feelings', 'plum'),
  ('Questions', 'slate'),
  ('Slang & humour', 'amber');

-- A wish may carry the word already, written at a computer by whoever
-- wishes; the speaker sees it filled in, corrects it if needed and records.
ALTER TABLE learn_word_wishes
  ADD COLUMN front   TEXT CHECK (btrim(front) <> ''),
  ADD COLUMN usage   TEXT,
  ADD COLUMN example TEXT;

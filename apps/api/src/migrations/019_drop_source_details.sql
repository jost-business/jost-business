-- A recording is only the material its cards are cut from: what counts is
-- each card with its clip, its words and its labels. Its title, reel link
-- and creator were never needed, so they go; the list names a recording by
-- when it was made.
ALTER TABLE learn_sources
  DROP COLUMN title,
  DROP COLUMN reel_url,
  DROP COLUMN creator;

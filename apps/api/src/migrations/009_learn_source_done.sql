-- A recording can be marked done once its words are cards (ADR 0008): its
-- sound is deleted to save space on the server. Title, reel link and creator
-- stay, with the cards made from it; the cards keep their own clips.
ALTER TABLE learn_sources ALTER COLUMN audio_file DROP NOT NULL;
ALTER TABLE learn_sources ADD COLUMN done_at TIMESTAMPTZ;
ALTER TABLE learn_sources
  ADD CONSTRAINT learn_sources_done_check CHECK ((audio_file IS NULL) = (done_at IS NOT NULL));

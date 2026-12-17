-- Visitors may go through the cards of one account without logging in
-- (ADR 0011). Which account is a setting in the database, made with the
-- share-learn script, so it changes without a new build or restart.
ALTER TABLE users ADD COLUMN learn_public BOOLEAN NOT NULL DEFAULT false;

-- At most one account is shown to visitors
CREATE UNIQUE INDEX users_one_learn_public_idx ON users (learn_public) WHERE learn_public;

-- When the user last saved the meal: the newest choice of a food is the one to
-- remember, also when it was made by correcting an old meal
ALTER TABLE meals ADD COLUMN saved_at TIMESTAMPTZ;
UPDATE meals SET saved_at = confirmed_at;

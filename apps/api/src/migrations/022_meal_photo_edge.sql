-- How large the photo was that a model got (its longer edge in pixels): the
-- size is a setting, and measuring has to keep the sizes apart
ALTER TABLE meal_estimates ADD COLUMN photo_edge INTEGER;
UPDATE meal_estimates SET photo_edge = 640 WHERE prompt_version IS NOT NULL;

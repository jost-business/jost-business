-- Lets a trip's id change (see cli/rename-trip.ts): its photo labels follow.
ALTER TABLE photo_labels
  DROP CONSTRAINT photo_labels_trip_id_fkey,
  ADD CONSTRAINT photo_labels_trip_id_fkey
    FOREIGN KEY (trip_id) REFERENCES trips (id) ON DELETE CASCADE ON UPDATE CASCADE;

-- 002 seeded Dakhla misspelled as "dakla". A new database gets the right id
-- here. A database whose trip already has photos keeps it until rename-trip
-- moves the photo folder along with it.
UPDATE trips SET id = '2025-03-dakhla' WHERE id = '2025-03-dakla' AND photos = '{}';

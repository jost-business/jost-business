-- A picture of a road trip's route, shown above its photos in the gallery.
-- The file sits next to the trip's photos; NULL for trips without a route.
ALTER TABLE trips ADD COLUMN route_map TEXT;

-- Infrastructure-only migration. Portable PGlite intentionally does not emulate PostGIS.
CREATE EXTENSION IF NOT EXISTS postgis;
ALTER TABLE store_locations ADD COLUMN IF NOT EXISTS geo geography(Point,4326);
CREATE INDEX IF NOT EXISTS locations_geo_gist_idx ON store_locations USING gist(geo);

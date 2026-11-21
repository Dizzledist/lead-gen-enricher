ALTER TABLE job_geographies ADD COLUMN geom geometry(MultiPolygon,4326);
CREATE INDEX job_geographies_geom_gist_idx ON job_geographies USING gist(geom);

import { it, expect } from 'vitest';
import { DuckDBInstance } from '@duckdb/node-api';
import { buildPlacesQuery } from '../packages/providers/src/overture-query.mjs';
import { parsePointWkb } from '@businessos/providers';
it('executes the actual v2 Places query against controlled native DuckDB geometry/struct fixtures', async () => {
  const instance = await DuckDBInstance.create(':memory:');
  const connection = await instance.connect();
  try {
    await connection.run(
      `CREATE TABLE fixture_places AS SELECT 'fixture-1' AS id,{'primary':'EXAMPLE Smoke Store'} AS names,'POINT(-80.831 35.209)'::GEOMETRY AS geometry,{'xmin':-80.831,'xmax':-80.831,'ymin':35.209,'ymax':35.209} AS bbox,[{'freeform':'100 Example Ave','country':'US'}] AS addresses,{'primary':'tobacco_shop','hierarchy':['shopping','tobacco_shop'],'alternates':[]::VARCHAR[]} AS taxonomy,'tobacco_shop' AS basic_category,[]::VARCHAR[] AS websites,[]::VARCHAR[] AS phones,[]::VARCHAR[] AS emails,[]::VARCHAR[] AS socials,'open' AS operating_status,0.8 AS confidence,[{'dataset':'synthetic fixture'}] AS sources`,
    );
    const rows = (
      await connection.runAndReadAll(
        buildPlacesQuery('fixture_places', [-81, 35, -80.75, 35.25], 20),
        ['', 'tobacco'],
      )
    ).getRowObjectsJson();
    expect(rows).toHaveLength(1);
    expect(parsePointWkb(String(rows[0].geometry_hex))).toEqual([-80.831, 35.209]);
    expect(
      (
        await connection.runAndReadAll(
          buildPlacesQuery('fixture_places', [-122, 37, -121, 38], 20),
          ['', 'tobacco'],
        )
      ).getRowObjectsJson(),
    ).toEqual([]);
  } finally {
    connection.closeSync();
    instance.closeSync();
  }
});

// Isolated native reader: no inherited application/database/model credentials.
import { DuckDBInstance } from '@duckdb/node-api';
import { Buffer } from 'node:buffer';
import { access, mkdir, writeFile, rename } from 'node:fs/promises';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { buildPlacesQuery } from './overture-query.mjs';
let input = '';
for await (const chunk of process.stdin) input += chunk;
if (input.length > 100000) throw new Error('Reader input exceeds limit.');
const { files, bbox, cursor, pageSize, pattern, extensionDir, tempDir, includeCbdNames } =
  JSON.parse(input);
if (
  !Array.isArray(files) ||
  files.length > 64 ||
  files.some(
    (file) =>
      !/^https:\/\/overturemaps-us-west-2\.s3\.us-west-2\.amazonaws\.com\/release\/\d{4}-\d{2}-\d{2}\.\d+\/theme=places\/type=place\/[a-zA-Z0-9._-]+\.parquet$/.test(
        file,
      ),
  )
)
  throw new Error('Unapproved Parquet asset.');
if (!bbox.every(Number.isFinite) || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 500)
  throw new Error('Invalid query bounds.');
const instance = await DuckDBInstance.create(':memory:', {
  memory_limit: '512MB',
  threads: '2',
  extension_directory: extensionDir,
  temp_directory: tempDir,
  max_temp_directory_size: '64MB',
  custom_extension_repository: 'https://extensions.duckdb.org',
});
const connection = await instance.connect();
try {
  const version = (
    await connection.runAndReadAll('SELECT version() AS version')
  ).getRowObjectsJson()[0].version;
  const platform = (await connection.runAndReadAll('PRAGMA platform')).getRowObjectsJson()[0]
    .platform;
  if (!/^v\d+\.\d+\.\d+$/.test(version) || !/^\w+$/.test(platform))
    throw new Error('Unsupported signed extension platform.');
  const directory = resolve(extensionDir, version, platform),
    extension = resolve(directory, 'httpfs.duckdb_extension');
  try {
    await access(extension);
  } catch {
    // The normal native installer fails on some Windows TLS setups. Fetch the same
    // official signed artifact over HTTPS; DuckDB still verifies its signature on LOAD.
    const response = await fetch(
      `https://extensions.duckdb.org/${version}/${platform}/httpfs.duckdb_extension.gz`,
      { redirect: 'error', signal: AbortSignal.timeout(25000) },
    );
    if (!response.ok) throw new Error(`Signed httpfs download returned HTTP ${response.status}.`);
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > 32 * 1024 * 1024) throw new Error('Signed extension exceeds 32 MB download cap.');
      chunks.push(chunk);
    }
    const binary = gunzipSync(Buffer.concat(chunks), { maxOutputLength: 128 * 1024 * 1024 });
    await mkdir(directory, { recursive: true });
    const temporary = extension + '.' + process.pid + '.tmp';
    await writeFile(temporary, binary);
    await rename(temporary, extension);
  }
  await connection.run('LOAD httpfs;');
  await connection.run('SET http_timeout=20; SET http_retries=0;');
  const paths = files.map((file) => "'" + file + "'").join(',');
  const query = buildPlacesQuery(
    `read_parquet([${paths}],hive_partitioning=true)`,
    bbox,
    pageSize,
    includeCbdNames === true,
  );
  const result = await connection.runAndReadAll(query, [cursor || '', pattern]);
  process.stdout.write(JSON.stringify(result.getRowObjectsJson()));
} finally {
  connection.closeSync();
  instance.closeSync();
}

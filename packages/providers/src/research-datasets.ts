import { parse } from 'csv-parse/sync';
import {
  DatasetRecord,
  DatasetImport,
  AppError,
  type DatasetRecord as RecordType,
} from '@businessos/core';
import { researchUrl } from './research-http';
export function parseResearchDataset(input: unknown) {
  const config = DatasetImport.parse(input);
  let raw: unknown;
  try {
    raw =
      config.format === 'json'
        ? JSON.parse(config.content)
        : parse(config.content, {
            columns: true,
            skip_empty_lines: true,
            bom: true,
            relax_column_count: false,
            max_record_size: 25000,
          });
  } catch {
    throw new AppError('DATASET_INVALID', 'Dataset must be valid JSON or CSV with headers.');
  }
  if (!Array.isArray(raw) || !raw.length || raw.length > 500)
    throw new AppError('DATASET_LIMIT', 'Import 1 to 500 records per batch.');
  const records: RecordType[] = raw.map((row) => {
    const item = { ...row };
    if (config.format === 'csv') {
      for (const key of ['tradeNames', 'people'])
        if (typeof item[key] === 'string') {
          try {
            item[key] = item[key] ? JSON.parse(item[key]) : [];
          } catch {
            throw new AppError('DATASET_INVALID', `CSV ${key} must contain a JSON array.`);
          }
        }
      for (const key of ['website', 'phone', 'email']) if (!item[key]) item[key] = null;
      item.isExample = item.isExample === 'true';
    }
    const record = DatasetRecord.parse(item);
    for (const url of [config.sourceUrl, record.sourceUrl, record.website].filter(
      (x): x is string => !!x,
    )) {
      if (
        record.isExample &&
        record.legalName.includes('EXAMPLE') &&
        new URL(url).hostname.endsWith('.example')
      )
        continue;
      researchUrl(url);
    }
    if (record.isExample && !record.legalName.includes('EXAMPLE'))
      throw new AppError(
        'EXAMPLE_REQUIRED',
        'Example imports need EXAMPLE names and reserved evidence.',
      );
    if (
      record.isExample &&
      [record.sourceUrl, config.sourceUrl].some(
        (url) => !new URL(url).hostname.endsWith('.example'),
      )
    )
      throw new AppError('EXAMPLE_REQUIRED', 'Example imports must use reserved source domains.');
    if (!record.isExample && new URL(record.sourceUrl).hostname.endsWith('.example'))
      throw new AppError('EXAMPLE_REQUIRED', 'Reserved evidence cannot be imported as real data.');
    return record;
  });
  return { config, records };
}

export function buildPlacesQuery(relation, bounds, pageSize, includeCbdNames = false) {
  const [west, south, east, north] = bounds;
  if (
    !bounds.every(Number.isFinite) ||
    !Number.isInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > 500
  )
    throw new Error('Invalid query bounds.');
  const nameMatch = includeCbdNames
    ? " OR regexp_matches(lower(coalesce(names.primary,'')), '(^|[^a-z0-9])(cbd|cannabidiol|hemp)([^a-z0-9]|$)')"
    : '';
  return `SELECT id,names.primary AS name,hex(ST_AsWKB(geometry)) AS geometry_hex,to_json(addresses) AS addresses_json,to_json(taxonomy) AS taxonomy_json,basic_category,to_json(websites) AS websites_json,to_json(phones) AS phones_json,to_json(emails) AS emails_json,to_json(socials) AS socials_json,operating_status,confidence,to_json(sources) AS sources_json FROM ${relation} WHERE bbox.xmin>=${west} AND bbox.xmin<${east} AND bbox.ymin>=${south} AND bbox.ymin<${north} AND id > ? AND (regexp_matches(lower(coalesce(CAST(to_json(taxonomy) AS VARCHAR),'')||' '||coalesce(basic_category,'')),?)${nameMatch}) ORDER BY id LIMIT ${pageSize + 1}`;
}

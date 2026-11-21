import {
  STATES,
  canonicalDomain,
  normalize,
  type Candidate,
  type DiscoveryCategoryMatch,
} from '@businessos/core';
import type { SourceRecord } from './types';
export function clean(value: unknown) {
  return typeof value === 'string' ? value.normalize('NFKC').replace(/\s+/g, ' ').trim() : '';
}
export function normalizeState(value: unknown) {
  const state = clean(value).replace(/^US[-_]/i, '');
  return (
    STATES.find(
      ([code, name]) => code === state.toUpperCase() || name.toLowerCase() === state.toLowerCase(),
    )?.[0] ?? ''
  );
}
export function normalizeEmail(value: unknown): string | null {
  const email = clean(value)
    .replace(/^mailto:/i, '')
    .split(/[;?]/)[0]
    .trim()
    .toLowerCase();
  return /^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(email) ? email : null;
}
export function extractEmails(text: string) {
  return [
    ...new Set(
      (text.match(/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}/gi) ?? [])
        .map(normalizeEmail)
        .filter((e): e is string => !!e),
    ),
  ];
}
export function normalizePhone(value: unknown): string | null {
  const original = clean(value);
  const digits = original.replace(/\D/g, '');
  if (digits.length === 10) return '+1' + digits;
  if (digits.length === 11 && digits.startsWith('1')) return '+' + digits;
  return null;
}
export function normalizeWebsite(value: unknown): string | null {
  let raw = clean(value);
  if (!raw) return null;
  if (!/^https?:\/\//i.test(raw)) raw = 'https://' + raw;
  try {
    const url = new URL(raw);
    if (
      !['https:', 'http:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      !url.hostname.includes('.') ||
      /^(localhost|.*\.localhost|.*\.local)$/.test(url.hostname)
    )
      return null;
    url.hash = '';
    url.hostname = url.hostname.toLowerCase();
    return url.href;
  } catch {
    return null;
  }
}
export function normalizeAddress(value: string) {
  return clean(value)
    .toLowerCase()
    .replace(
      /\b(street|avenue|road|boulevard|drive|lane|highway|suite)\b/g,
      (word) =>
        ({
          street: 'st',
          avenue: 'ave',
          road: 'rd',
          boulevard: 'blvd',
          drive: 'dr',
          lane: 'ln',
          highway: 'hwy',
          suite: 'ste',
        })[word]!,
    )
    .replace(/[^a-z0-9]/g, '');
}
export function categoryFor(values: string[], selected: string[]): string | null {
  const text = values.map((v) => clean(v).toLowerCase().replace(/[_-]/g, ' ')).join(' ');
  const predicates: Record<string, RegExp> = {
    'Vape shops': /\b(vape|vaping|e cigarette|electronic cigarette)\b/,
    'Smoke shops': /\b(smoke|smoking|tobacco)\b/,
    'Tobacco shops': /\b(tobacco|cigar)\b/,
    'Head shops': /\b(head ?shop|cannabis accessories)\b/,
    'CBD stores': /\b(cbd|cannabidiol|hemp)\b/,
  };
  return (
    selected.find((category) =>
      (
        predicates[category] ??
        new RegExp('^' + category.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$')
      ).test(text),
    ) ?? null
  );
}
export function matchDiscoveryCategory(
  values: string[],
  selected: string[],
  businessName: string,
  nameCategories = ['CBD stores'],
): DiscoveryCategoryMatch | null {
  for (const category of selected) {
    const matchedValues = values.filter((value) => categoryFor([value], [category]));
    if (matchedValues.length)
      return { category, basis: 'source_category', reviewRequired: false, matchedValues };
    if (nameCategories.includes(category) && categoryFor([businessName], [category]))
      return {
        category,
        basis: 'business_name',
        reviewRequired: true,
        matchedValues: [businessName],
      };
  }
  return null;
}
export function distanceMeters(
  a: Pick<Candidate, 'latitude' | 'longitude'>,
  b: Pick<Candidate, 'latitude' | 'longitude'>,
) {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad,
    dLon = (b.longitude - a.longitude) * rad;
  const q =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2;
  return 6371008.8 * 2 * Math.atan2(Math.sqrt(q), Math.sqrt(Math.max(0, 1 - q)));
}
export function similarity(a: string, b: string) {
  const x = normalize(a),
    y = normalize(b);
  if (x === y) return 1;
  if (!x || !y) return 0;
  const grams = (s: string) =>
    new Set(Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2)));
  const p = grams(x),
    q = grams(y);
  return (2 * [...p].filter((g) => q.has(g)).length) / Math.max(1, p.size + q.size);
}
export function matchSourceRecord(
  incoming: SourceRecord,
  existing: Candidate,
): { decision: 'merge' | 'review' | 'distinct'; reason: string; confidence: number } {
  if (incoming.isExample !== existing.isExample)
    return { decision: 'distinct', reason: 'Real and example records are isolated', confidence: 0 };
  const names = similarity(incoming.name, existing.name),
    a = normalizeAddress(incoming.address),
    b = normalizeAddress(existing.address);
  const sameAddress =
    !!a &&
    a === b &&
    normalize(incoming.city) === normalize(existing.city) &&
    incoming.state === existing.state;
  const distinctAddress = !!a && !!b && a !== b;
  const phone =
    !!incoming.phone && normalizePhone(incoming.phone) === normalizePhone(existing.phone);
  const domain =
    !!canonicalDomain(incoming.website) &&
    canonicalDomain(incoming.website) === canonicalDomain(existing.website);
  const validGeo =
    [incoming.latitude, incoming.longitude, existing.latitude, existing.longitude].every(
      Number.isFinite,
    ) && !(existing.latitude === 0 && existing.longitude === 0);
  const distance = validGeo ? distanceMeters(incoming, existing) : Infinity;
  if (sameAddress && names >= 0.85)
    return {
      decision: 'merge',
      reason: 'Matching normalized name and physical address',
      confidence: 98,
    };
  if (!distinctAddress && names >= 0.92 && distance <= 35 && (phone || domain))
    return {
      decision: 'merge',
      reason: 'Strong name, proximity, and published contact agreement',
      confidence: 96,
    };
  if (distinctAddress && distance > 100)
    return { decision: 'distinct', reason: 'Distinct physical locations', confidence: 98 };
  if (sameAddress || (names >= 0.65 && distance <= 100) || ((phone || domain) && distance <= 100))
    return {
      decision: 'review',
      reason: 'Possible match; insufficient independent location evidence',
      confidence: 65,
    };
  return { decision: 'distinct', reason: 'Insufficient matching evidence', confidence: 0 };
}

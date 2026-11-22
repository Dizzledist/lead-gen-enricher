import type { Candidate, SearchConfig } from '@businessos/core';
import type { Feature, Polygon, MultiPolygon } from 'geojson';
export type SourceId = 'mock' | 'osm' | 'overture' | 'smokeshops';
export type Boundary = {
  id: string;
  name: string;
  state: string;
  geometry: Feature<Polygon | MultiPolygon>;
  sourceUrl: string;
  retrievedAt: string;
  center?: [number, number];
  radiusMiles?: number;
};
export type Partition = {
  id: string;
  boundaryId: string;
  state: string;
  bbox: [number, number, number, number];
};
export type SourceRecord = Candidate & {
  sourceId: SourceId;
  origin: 'real' | 'mock' | 'imported' | 'manual';
  retrievedAt: string;
  license: string;
  raw: Record<string, unknown>;
  socials: string[];
  operatingStatus: string | null;
  evidence: Record<string, unknown>;
  categories: string[];
  release?: string;
};
export type DiscoveryPage = {
  records: SourceRecord[];
  cursor: string | null;
  done: boolean;
  requests: number;
  scanned: number;
  rejected: number;
  warnings: string[];
};
export type DiscoveryContext = {
  config: SearchConfig;
  boundary: Boundary;
  partition: Partition;
  cursor: string | null;
  pageSize: number;
  signal: AbortSignal;
  release?: string;
};
export interface PagedDiscoveryAdapter {
  id: SourceId;
  discoverPage(context: DiscoveryContext): Promise<DiscoveryPage>;
}
export class SourceError extends Error {
  targetUrl?: string;
  attempts?: number;
  constructor(
    public code: string,
    message: string,
    public retryable = false,
    public status?: number,
  ) {
    super(message);
    this.name = 'SourceError';
  }
}
export interface JsonTransport {
  json<T>(
    url: string,
    options?: {
      method?: 'GET' | 'POST';
      body?: string;
      signal?: AbortSignal;
      maxBytes?: number;
      headers?: Record<string, string>;
    },
  ): Promise<T>;
}

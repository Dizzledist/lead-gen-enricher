import { request } from 'node:https';
import { lookup } from 'node:dns/promises';
import { AppError, type MeteredProvider } from '@businessos/core';
import { publicAddress } from './http';
export type ApiRequest = {
  credential: string;
  method?: 'GET' | 'POST';
  query?: Record<string, string>;
  body?: unknown;
  signal: AbortSignal;
};
export interface MeteredTransport {
  readonly fixture?: boolean;
  json(provider: MeteredProvider, path: string, input: ApiRequest): Promise<unknown>;
}
export class MeteredApiError extends AppError {
  constructor(
    public readonly httpStatus: number,
    public readonly retryAfterSeconds = 60,
  ) {
    super(
      'PROVIDER_HTTP_' + httpStatus,
      'Provider returned HTTP ' + httpStatus + '. Credentials and response bodies are withheld.',
      502,
    );
  }
}
export class MeteredHttp implements MeteredTransport {
  async json(provider: MeteredProvider, path: string, input: ApiRequest) {
    if (!input.credential)
      throw new AppError('PROVIDER_NOT_CONFIGURED', 'Configure the server-side provider key.', 422);
    const host = provider === 'search' ? 'serpapi.com' : 'api.openmart.ai';
    const permitted =
      provider === 'search'
        ? ['/account.json', '/search.json'].includes(path) &&
          (!input.method || input.method === 'GET')
        : ['/api/v2/credit-balance', '/api/v1/search', '/api/v1/task/batch/find_people'].includes(
            path,
          ) ||
          /^\/api\/v1\/task\/(?:batch\/[a-zA-Z0-9-]+\/(?:status|task_ids)|[a-zA-Z0-9-]+)$/.test(
            path,
          );
    if (!permitted)
      throw new AppError('PROVIDER_PATH_DENIED', 'Unsupported provider API operation.', 403);
    const url = new URL(path, 'https://' + host);
    for (const [key, value] of Object.entries(input.query ?? {})) url.searchParams.set(key, value);
    if (provider === 'search') url.searchParams.set('api_key', input.credential);
    const signal = AbortSignal.any([input.signal, AbortSignal.timeout(20000)]);
    const addresses = await lookup(host, { all: true });
    signal.throwIfAborted();
    if (!addresses.length || addresses.some((a) => !publicAddress(a.address)))
      throw new AppError('PRIVATE_NETWORK', 'Provider DNS returned a non-public address.', 502);
    const address = addresses.find((a) => a.family === 4) ?? addresses[0];
    const body = input.body === undefined ? undefined : JSON.stringify(input.body);
    return new Promise<unknown>((resolve, reject) => {
      const req = request(
        url,
        {
          method: input.method ?? 'GET',
          signal,
          family: address.family,
          lookup: (_h, _o, cb) => cb(null, address.address, address.family),
          headers: {
            accept: 'application/json',
            'user-agent': 'BusinessOSResearch/0.5',
            ...(provider === 'openmart' ? { authorization: 'Bearer ' + input.credential } : {}),
            ...(body
              ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) }
              : {}),
          },
        },
        (res) => {
          const chunks: Buffer[] = [];
          let bytes = 0;
          res.on('data', (chunk: Buffer) => {
            bytes += chunk.length;
            if (bytes > 2 * 1024 * 1024) req.destroy(new Error('RESPONSE_LIMIT'));
            else chunks.push(chunk);
          });
          res.on('end', () => {
            if (res.statusCode !== 200) {
              reject(
                new MeteredApiError(
                  res.statusCode ?? 502,
                  Math.min(3600, Math.max(1, Number(res.headers['retry-after']) || 60)),
                ),
              );
              return;
            }
            try {
              resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
            } catch {
              reject(new AppError('PROVIDER_INVALID_JSON', 'Provider returned invalid JSON.', 502));
            }
          });
        },
      );
      // Do not propagate Node errors containing a credential-bearing URL or headers.
      req.on('error', () =>
        reject(
          new AppError(
            'PROVIDER_OUTCOME_UNKNOWN',
            'Provider outcome is unknown; the reservation is retained and will not be automatically resubmitted.',
            502,
          ),
        ),
      );
      req.end(body);
    });
  }
}

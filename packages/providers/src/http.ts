import { request } from 'node:https';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { SourceError, type JsonTransport } from './types';
const HOSTS = ['tigerweb.geo.census.gov', 'stac.overturemaps.org', 'overpass-api.de'];
export function publicAddress(address: string) {
  const ip = address.toLowerCase();
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number);
    return !(
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || b === 0)) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && (b === 18 || b === 19 || b === 51)) ||
      (a === 192 && b === 2) ||
      (a === 203 && b === 0)
    );
  }
  // Deny mapped/compatible IPv4 and non-global IPv6; permit global unicast only.
  return isIP(ip) === 6 && /^[23][0-9a-f]{3}:/.test(ip) && !ip.startsWith('2001:db8:');
}
export function validateOutboundUrl(value: string, hosts: readonly string[] = HOSTS) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new SourceError('INVALID_URL', 'Source URL is invalid.');
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    (url.port && url.port !== '443') ||
    !hosts.includes(url.hostname) ||
    isIP(url.hostname)
  )
    throw new SourceError(
      'UNSAFE_URL',
      'Only approved public HTTPS discovery hosts are permitted.',
    );
  return url;
}
const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
export class SafeJsonTransport implements JsonTransport {
  private tails = new Map<string, Promise<unknown>>();
  constructor(
    private hosts: readonly string[] = HOSTS,
    private paceMs = 1200,
  ) {}
  async json<T>(value: string, options: Parameters<JsonTransport['json']>[1] = {}): Promise<T> {
    const url = validateOutboundUrl(value, this.hosts);
    const previous = this.tails.get(url.hostname) ?? Promise.resolve();
    const operation = previous
      .catch(() => {})
      .then(async () => {
        for (let attempt = 0; attempt < 3; attempt++) {
          options.signal?.throwIfAborted();
          await wait(this.paceMs, options.signal);
          try {
            return await this.once<T>(url, options);
          } catch (error) {
            if (error instanceof SourceError) error.attempts = attempt + 1;
            if (!(error instanceof SourceError) || !error.retryable || attempt === 2) throw error;
            await wait(1500 * 2 ** attempt, options.signal);
          }
        }
        throw new SourceError('REQUEST_FAILED', 'Source request failed.');
      });
    this.tails.set(
      url.hostname,
      operation.then(
        () => {},
        () => {},
      ),
    );
    return operation;
  }
  private async once<T>(url: URL, options: Parameters<JsonTransport['json']>[1] = {}): Promise<T> {
    const addresses = await lookup(url.hostname, { all: true });
    if (!addresses.length || addresses.some((a) => !publicAddress(a.address)))
      throw new SourceError(
        'PRIVATE_NETWORK',
        'Source DNS resolved to a private or reserved address.',
      );
    const chosen = addresses.find((a) => a.family === 4) ?? addresses[0];
    const requestSignal = AbortSignal.any([
      options.signal ?? new AbortController().signal,
      AbortSignal.timeout(25000),
    ]);
    return new Promise<T>((resolve, reject) => {
      const req = request(
        url,
        {
          method: options.method ?? 'GET',
          signal: requestSignal,
          family: chosen.family,
          headers: {
            'user-agent':
              process.env.DISCOVERY_USER_AGENT ||
              'BusinessOS/0.2 (bounded local business research)',
            accept: 'application/json',
            ...options.headers,
          },
          lookup: (_host, _opts, callback) => callback(null, chosen.address, chosen.family),
          timeout: 25000,
        },
        (res) => {
          if (res.statusCode !== 200) {
            res.resume();
            reject(
              new SourceError(
                'HTTP_ERROR',
                `Source returned HTTP ${res.statusCode}.`,
                [429, 502, 503, 504].includes(res.statusCode ?? 0),
                res.statusCode,
              ),
            );
            return;
          }
          let size = 0;
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > (options.maxBytes ?? 8 * 1024 * 1024)) {
              req.destroy();
              reject(new SourceError('RESPONSE_LIMIT', 'Source response exceeded its byte limit.'));
            } else chunks.push(chunk);
          });
          res.on('error', reject);
          res.on('end', () => {
            try {
              resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')) as T);
            } catch {
              reject(new SourceError('INVALID_RESPONSE', 'Source did not return valid JSON.'));
            }
          });
        },
      );
      req.on('timeout', () =>
        req.destroy(new SourceError('TIMEOUT', 'Source request timed out.', true)),
      );
      req.on('error', (error) =>
        reject(
          options.signal?.aborted
            ? options.signal.reason
            : error instanceof SourceError
              ? error
              : new SourceError('NETWORK_ERROR', error.message, true),
        ),
      );
      if (options.body) req.write(options.body);
      req.end();
    });
  }
}

import { request } from 'node:https';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { publicAddress } from './http';
import { SourceError } from './types';
export type ResearchResponse = {
  url: string;
  status: number;
  type: string;
  body: Buffer;
  location?: string;
};
export interface ResearchTransport {
  get(url: string, signal: AbortSignal): Promise<ResearchResponse>;
}
export function researchUrl(value: string, host?: string) {
  const url = new URL(value);
  // Published http websites are upgraded; no insecure fallback or arbitrary ports.
  if (url.protocol === 'http:' && !url.port) url.protocol = 'https:';
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    (url.port && url.port !== '443') ||
    isIP(url.hostname) ||
    !url.hostname.includes('.') ||
    /\.(local|localhost|internal|example|test|invalid)$/i.test(url.hostname) ||
    url.hostname === 'localhost'
  )
    throw new SourceError('UNSAFE_URL', 'Only public HTTPS business websites are permitted.');
  if (host && url.hostname.replace(/^www\./, '') !== host.replace(/^www\./, ''))
    throw new SourceError(
      'DOMAIN_RESTRICTED',
      'Cross-domain research requires separate access review.',
    );
  if (/(^|\.)smokeshops\.com$/i.test(url.hostname))
    throw new SourceError('SOURCE_BLOCKED', 'SmokeShops.com access remains blocked.');
  url.hash = '';
  return url;
}
export class ResearchHttp implements ResearchTransport {
  async get(value: string, signal: AbortSignal): Promise<ResearchResponse> {
    const url = researchUrl(value),
      deadline = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
    const addresses = await Promise.race([
      lookup(url.hostname, { all: true }),
      new Promise<never>((_, reject) => {
        deadline.addEventListener('abort', () => reject(deadline.reason), { once: true });
      }),
    ]);
    deadline.throwIfAborted();
    if (!addresses.length || addresses.some((a) => !publicAddress(a.address)))
      throw new SourceError('PRIVATE_NETWORK', 'DNS returned a private or reserved address.');
    const chosen = addresses.find((a) => a.family === 4) ?? addresses[0];
    return new Promise((resolve, reject) => {
      const req = request(
        url,
        {
          signal: deadline,
          headers: {
            'user-agent': 'BusinessOSResearch/0.3 (public business contact research; no messaging)',
            accept: 'text/html,application/pdf,text/plain;q=0.9',
            'accept-encoding': 'identity',
          },
          family: chosen.family,
          lookup: (_h, _o, cb) => cb(null, chosen.address, chosen.family),
        },
        (res) => {
          let size = 0;
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > 2 * 1024 * 1024)
              req.destroy(
                new SourceError(
                  'RESPONSE_LIMIT',
                  'Research response exceeds 2 MB.',
                  false,
                  res.statusCode,
                ),
              );
            else chunks.push(chunk);
          });
          res.on('error', reject);
          res.on('end', () =>
            resolve({
              url: url.href,
              status: res.statusCode ?? 0,
              type: String(res.headers['content-type'] ?? ''),
              body: Buffer.concat(chunks),
              location: res.headers.location,
            }),
          );
        },
      );
      req.on('error', reject);
      req.end();
    });
  }
}

import { it, expect, vi } from 'vitest';
import { createServer } from 'node:net';
import type { RequestOptions } from 'node:https';
import type { IncomingMessage } from 'node:http';
import { MeteredHttp } from '../packages/providers/src/metered-http';

const fixture = vi.hoisted(() => ({ port: 0 }));
vi.mock('node:dns/promises', () => ({
  lookup: async () => [{ address: '93.184.216.34', family: 4 }],
}));
vi.mock('node:https', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:https')>();
  return {
    ...actual,
    request: (url: URL, options: RequestOptions, listener: (res: IncomingMessage) => void) => {
      const pinnedLookup = options.lookup!;
      // Only redirect the fixture socket. Preserve Node's real DNS options and callback
      // contract so family auto-selection can reproduce ERR_INVALID_IP_ADDRESS.
      return actual.request(
        url,
        {
          ...options,
          port: fixture.port,
          lookup: (host, opts, callback) =>
            pinnedLookup(host, opts, (error, _address, family) =>
              callback(error, '127.0.0.1', family),
            ),
        },
        listener,
      );
    },
  };
});

it('reaches the pinned socket using the native Node DNS contract without external requests', async () => {
  let connected = false;
  const server = createServer((socket) => {
    connected = true;
    // Stop before any application data. This exercises native DNS/TCP, not a vendor API.
    socket.destroy();
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('EXAMPLE fixture port missing');
  fixture.port = address.port;
  try {
    await expect(
      new MeteredHttp().json('search', '/account.json', {
        credential: 'EXAMPLE-fixture-key',
        signal: AbortSignal.timeout(3000),
      }),
    ).rejects.toMatchObject({ code: 'PROVIDER_OUTCOME_UNKNOWN' });
    expect(connected).toBe(true);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { actor, authConfig, createSession, validOrigin } from '../apps/web/src/lib/auth';
const cookie = vi.hoisted(() => ({ value: undefined as string | undefined }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => (cookie.value ? { value: cookie.value } : undefined) }),
}));
beforeEach(() => {
  cookie.value = undefined;
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('LOCAL_DEMO', 'true');
  vi.stubEnv('SESSION_SECRET', 'test-only-session-key-01234567890123456789');
  vi.stubEnv('INTERNAL_API_TOKEN', 'test-only-internal-key-01234567890123456789');
  vi.stubEnv('APP_ACCESS_TOKEN', 'test-only-admin-access-token');
  vi.stubEnv('APP_ORIGIN', 'https://businessos.example');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});
describe('bootstrap authentication boundary', () => {
  it('cannot enable local demo identity in production', async () => {
    expect(authConfig().demo).toBe(false);
    expect(await actor()).toBeNull();
  });
  it('requires explicit production secrets and origin', () => {
    vi.stubEnv('SESSION_SECRET', '');
    expect(() => authConfig()).toThrow('Configure');
  });
  it('requires the configured exact write origin', () => {
    expect(
      validOrigin(
        new Request('http://localhost:3000/api/jobs', {
          headers: { origin: 'https://businessos.example' },
        }),
      ),
    ).toBe(true);
    for (const origin of [
      'https://evil.example',
      'http://businessos.example',
      'https://businessos.example:4000',
    ])
      expect(
        validOrigin(new Request('http://localhost:3000/api/jobs', { headers: { origin } })),
      ).toBe(false);
    expect(validOrigin(new Request('http://localhost:3000/api/jobs'))).toBe(false);
  });
  it('accepts signed sessions and rejects tampered payloads/signatures', async () => {
    cookie.value = createSession();
    expect(await actor()).toBe('local-admin');
    cookie.value = cookie.value.slice(0, -2) + '!!';
    expect(await actor()).toBeNull();
    cookie.value = 'malformed';
    expect(await actor()).toBeNull();
  });
  it('expires sessions after eight hours', async () => {
    vi.useFakeTimers();
    cookie.value = createSession();
    vi.advanceTimersByTime(8 * 60 * 60 * 1000 + 1);
    expect(await actor()).toBeNull();
  });
});

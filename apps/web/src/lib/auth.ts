import { createHmac, timingSafeEqual, randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
const demo = () => process.env.LOCAL_DEMO === 'true' && process.env.NODE_ENV !== 'production';
export function authConfig() {
  const secret =
    process.env.SESSION_SECRET ||
    (demo() ? 'businessos-local-session-secret-only-for-development' : '');
  const internal =
    process.env.INTERNAL_API_TOKEN || (demo() ? 'businessos-local-internal-demo-token' : '');
  const origin =
    process.env.APP_ORIGIN || (demo() ? `http://127.0.0.1:${process.env.PORT || 3000}` : '');
  if (
    secret.length < 32 ||
    internal.length < 32 ||
    !origin ||
    (!demo() && !process.env.APP_ACCESS_TOKEN)
  )
    throw new Error(
      'Configure SESSION_SECRET, INTERNAL_API_TOKEN, APP_ORIGIN, and APP_ACCESS_TOKEN before running outside local demo.',
    );
  return { secret, internal, origin: new URL(origin).origin, demo: demo() };
}
export function validOrigin(request: Request) {
  return request.headers.get('origin') === authConfig().origin;
}
function sign(value: string) {
  return createHmac('sha256', authConfig().secret).update(value).digest('base64url');
}
export function secureEqual(a: string, b: string) {
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export function createSession() {
  const payload = Buffer.from(
    JSON.stringify({
      sub: 'local-admin',
      exp: Date.now() + 8 * 60 * 60 * 1000,
      nonce: randomBytes(16).toString('hex'),
    }),
  ).toString('base64url');
  return payload + '.' + sign(payload);
}
export async function actor() {
  if (authConfig().demo) return 'local-admin';
  const cookie = (await cookies()).get('businessos-session')?.value;
  if (!cookie) return null;
  const [payload, signature] = cookie.split('.');
  if (!payload || !signature || !secureEqual(sign(payload), signature)) return null;
  try {
    const session = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return session.exp > Date.now() && session.sub === 'local-admin'
      ? (session.sub as string)
      : null;
  } catch {
    return null;
  }
}

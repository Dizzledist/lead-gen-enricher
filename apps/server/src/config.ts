export function runtimeConfig() {
  const demo = process.env.LOCAL_DEMO === 'true' && process.env.NODE_ENV !== 'production';
  const token =
    process.env.INTERNAL_API_TOKEN || (demo ? 'businessos-local-internal-demo-token' : '');
  if (!token || (!demo && token.length < 32))
    throw new Error(
      'Set INTERNAL_API_TOKEN (at least 32 characters), or use LOCAL_DEMO=true in development.',
    );
  if (process.env.ENABLE_LIVE_PROVIDERS === 'true' || process.env.ENABLE_LIVE_OUTREACH === 'true')
    throw new Error(
      'Paid/model providers and live outreach cannot be enabled. Public discovery is governed by workspace source controls.',
    );
  return { demo, token, port: Number(process.env.API_PORT ?? 4000) };
}

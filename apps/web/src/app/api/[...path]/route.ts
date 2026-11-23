import { NextRequest, NextResponse } from 'next/server';
import { actor, authConfig, validOrigin } from '@/lib/auth';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
async function proxy(req: NextRequest) {
  try {
    const userId = await actor();
    if (!userId)
      return NextResponse.json(
        { error: { code: 'UNAUTHORIZED', message: 'Sign in to continue.' } },
        { status: 401 },
      );
    if (req.method !== 'GET' && !validOrigin(req))
      return NextResponse.json({ error: { message: 'Invalid request origin.' } }, { status: 403 });
    const destination = new URL(
      req.nextUrl.pathname + req.nextUrl.search,
      process.env.API_BASE_URL ?? 'http://127.0.0.1:4000',
    );
    const input = req.method === 'GET' ? undefined : await req.text();
    if (
      input &&
      Buffer.byteLength(input) >
        (['/research-import', '/state-records'].some((path) => req.nextUrl.pathname.endsWith(path))
          ? 524288
          : 32768)
    )
      return NextResponse.json({ error: { message: 'Request too large.' } }, { status: 413 });
    const response = await fetch(destination, {
      method: req.method,
      headers: {
        authorization: `Bearer ${authConfig().internal}`,
        'x-actor-id': userId,
        'content-type': 'application/json',
        'idempotency-key': req.headers.get('idempotency-key') ?? '',
      },
      body: input,
      cache: 'no-store',
      signal: AbortSignal.timeout(req.nextUrl.pathname.endsWith('/state-records') ? 60000 : 20000),
    });
    return new Response(response.body, {
      status: response.status,
      headers: {
        'content-type': response.headers.get('content-type') ?? 'application/json',
        ...(response.headers.has('content-disposition')
          ? { 'content-disposition': response.headers.get('content-disposition')! }
          : {}),
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      },
    });
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'API unavailable');
    return NextResponse.json(
      {
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message:
            'The BusinessOS API is unavailable. Start the API service and check its configuration.',
        },
      },
      { status: 503 },
    );
  }
}
export { proxy as GET, proxy as POST };

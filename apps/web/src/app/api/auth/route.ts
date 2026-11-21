import { NextRequest, NextResponse } from 'next/server';
import { authConfig, createSession, secureEqual, validOrigin } from '@/lib/auth';
export const runtime = 'nodejs';
const attempts = new Map<string, { count: number; reset: number }>();
export async function POST(req: NextRequest) {
  if (!validOrigin(req))
    return NextResponse.json({ error: { message: 'Invalid request origin.' } }, { status: 403 });
  const config = authConfig();
  const key = 'local-admin';
  const state = attempts.get(key);
  if (state && state.reset > Date.now() && state.count >= 10)
    return NextResponse.json(
      { error: { message: 'Too many attempts. Try again in 15 minutes.' } },
      { status: 429 },
    );
  const input = await req.json().catch(() => ({}));
  if (!config.demo && !secureEqual(String(input.token ?? ''), process.env.APP_ACCESS_TOKEN ?? '')) {
    attempts.set(key, {
      count: state && state.reset > Date.now() ? state.count + 1 : 1,
      reset: state && state.reset > Date.now() ? state.reset : Date.now() + 900000,
    });
    return NextResponse.json({ error: { message: 'Access token is incorrect.' } }, { status: 401 });
  }
  attempts.delete(key);
  const response = NextResponse.json({ ok: true });
  response.cookies.set('businessos-session', createSession(), {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 28800,
  });
  return response;
}
export async function DELETE(req: NextRequest) {
  if (!validOrigin(req))
    return NextResponse.json({ error: { message: 'Invalid request origin.' } }, { status: 403 });
  const response = NextResponse.json({ ok: true });
  response.cookies.delete('businessos-session');
  return response;
}

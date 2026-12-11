import { randomBytes } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { GOOGLE_STATE_COOKIE, publicOrigin } from '@/lib/authCookies';

const BACKEND_URL = process.env.BACKEND_URL ?? 'http://localhost:3000';

// GET /api/google/start — sends the browser to Google's account picker
export async function GET(req: NextRequest) {
  const origin = publicOrigin(req);
  const back = (msg: string) => NextResponse.redirect(`${origin}/login?error=${encodeURIComponent(msg)}`);

  const cfg = await fetch(new URL('/api/v1/auth/google/config', BACKEND_URL), { cache: 'no-store' })
    .then((r) => r.json() as Promise<{ enabled?: boolean; clientId?: string }>)
    .catch(() => null);
  if (!cfg?.enabled || !cfg.clientId) return back('ยังไม่ได้เปิดล็อกอินด้วย Google');

  const state = randomBytes(24).toString('base64url');
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', cfg.clientId);
  url.searchParams.set('redirect_uri', `${origin}/api/google/callback`);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'openid email');
  url.searchParams.set('state', state);
  url.searchParams.set('prompt', 'select_account');

  const res = NextResponse.redirect(url.toString());
  res.cookies.set(GOOGLE_STATE_COOKIE, state, {
    httpOnly: true,
    secure: origin.startsWith('https://'),
    sameSite: 'lax',
    maxAge: 600,
    path: '/api/google',
  });
  return res;
}

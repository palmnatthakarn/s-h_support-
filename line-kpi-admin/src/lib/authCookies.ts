import type { NextRequest, NextResponse } from 'next/server';

const IS_PROD = process.env.NODE_ENV === 'production';
const COOKIE_MAX_AGE = 60 * 60 * 24 * 7; // 7 days

export interface LoginResult {
  token: string;
  user: { username: string; displayName: string; isSuperAdmin: boolean; permissions: string[] };
}

/** Session cookies after any successful login (password or Google). */
export function setLoginCookies(response: NextResponse, data: LoginResult): void {
  // httpOnly cookie — not readable by JS, used by middleware
  response.cookies.set('auth-token', data.token, {
    httpOnly: true,
    secure: IS_PROD,
    sameSite: 'lax',
    maxAge: COOKIE_MAX_AGE,
    path: '/',
  });
  // Client-readable cookie — used by Sidebar to filter menus
  response.cookies.set('user-info', JSON.stringify(data.user), {
    httpOnly: false,
    secure: IS_PROD,
    sameSite: 'lax',
    maxAge: COOKIE_MAX_AGE,
    path: '/',
  });
}

/**
 * The address people opened the site at (e.g. the Funnel URL), for Google's redirect_uri.
 * PUBLIC_BASE_URL wins when set; otherwise the forwarded host from the tunnel, then the request.
 * Google only accepts redirect URIs registered on the OAuth client, so a forged header gets nowhere.
 */
export function publicOrigin(req: NextRequest): string {
  const fixed = process.env.PUBLIC_BASE_URL?.replace(/\/+$/, '');
  if (fixed) return fixed;
  const host = req.headers.get('x-forwarded-host')?.split(',')[0].trim() || req.headers.get('host');
  if (!host) return req.nextUrl.origin;
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
  const proto = req.headers.get('x-forwarded-proto')?.split(',')[0].trim() || (local ? 'http' : 'https');
  return `${proto}://${host}`;
}

export const GOOGLE_STATE_COOKIE = 'g-state';

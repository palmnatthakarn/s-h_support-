import { NextRequest, NextResponse } from 'next/server';
import { jwtVerify } from 'jose';
import { setLoginCookies, type LoginResult } from '@/lib/authCookies';

const BACKEND_URL = process.env.BACKEND_URL ?? 'http://localhost:3000';
const API_KEY = process.env.API_KEY ?? '';
const JWT_SECRET = new TextEncoder().encode(process.env.JWT_SECRET ?? '');

/** True when the auth-token cookie is a valid, unexpired JWT signed with JWT_SECRET. */
async function hasValidLogin(req: NextRequest): Promise<boolean> {
  const token = req.cookies.get('auth-token')?.value;
  if (!token || !process.env.JWT_SECRET) return false;
  try {
    await jwtVerify(token, JWT_SECRET);
    return true;
  } catch {
    return false;
  }
}

// Exact paths only: a prefix match would let "auth/..%2f<anything>" past the login gate.
const AUTH_PATHS = new Set(['auth/login', 'auth/logout', 'auth/me', 'auth/google/config']);

async function proxy(req: NextRequest, path: string): Promise<NextResponse> {
  const isAuthPath = AUTH_PATHS.has(path);

  // The page middleware skips /api/*, so this is the only gate: never spend the server-side
  // API key on a caller who is not logged in.
  if (!isAuthPath && !(await hasValidLogin(req))) {
    return NextResponse.json({ error: 'Unauthorized: login required' }, { status: 401 });
  }

  const url = new URL(`/api/v1/${path}`, BACKEND_URL);
  req.nextUrl.searchParams.forEach((value, key) => url.searchParams.set(key, value));

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  // API key not needed for public auth routes
  if (!isAuthPath) {
    headers['X-API-Key'] = API_KEY;
  }

  // Forward JWT as Authorization header: admin routes require it; other routes use it only to
  // record who acted (API key stays the gate). auth/me needs it too: it answers "who am I".
  if (!isAuthPath || path === 'auth/me') {
    const authToken = req.cookies.get('auth-token')?.value;
    if (authToken) {
      headers['Authorization'] = `Bearer ${authToken}`;
    }
  }

  const body = req.method !== 'GET' && req.method !== 'HEAD'
    ? await req.text()
    : undefined;

  const res = await fetch(url.toString(), {
    method: req.method,
    headers,
    body,
  });

  // ── Special handling: login ──────────────────────────────────
  if (path === 'auth/login') {
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return NextResponse.json(data, { status: res.status });
    }
    const data = await res.json() as LoginResult;
    const response = NextResponse.json({ user: data.user });

    setLoginCookies(response, data);

    return response;
  }

  // ── Special handling: logout ─────────────────────────────────
  if (path === 'auth/logout') {
    const response = NextResponse.json({ ok: true });
    response.cookies.delete('auth-token');
    response.cookies.delete('user-info');
    return response;
  }

  // ── Binary / non-JSON responses (e.g. proxied media images) ──
  const contentType = res.headers.get('content-type') ?? '';
  if (res.ok && !contentType.includes('application/json')) {
    const outHeaders: Record<string, string> = {};
    if (contentType) outHeaders['Content-Type'] = contentType;
    const cacheControl = res.headers.get('cache-control');
    if (cacheControl) outHeaders['Cache-Control'] = cacheControl;
    const contentLength = res.headers.get('content-length');
    if (contentLength) outHeaders['Content-Length'] = contentLength;
    outHeaders['X-Content-Type-Options'] = res.headers.get('x-content-type-options') ?? 'nosniff';
    return new NextResponse(res.body, { status: res.status, headers: outHeaders });
  }

  // ── Default: forward response as-is ─────────────────────────
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}

type Params = { params: Promise<{ path: string[] }> };

export async function GET(req: NextRequest, { params }: Params) {
  const { path } = await params;
  return proxy(req, path.join('/'));
}
export async function POST(req: NextRequest, { params }: Params) {
  const { path } = await params;
  return proxy(req, path.join('/'));
}
export async function PUT(req: NextRequest, { params }: Params) {
  const { path } = await params;
  return proxy(req, path.join('/'));
}
export async function DELETE(req: NextRequest, { params }: Params) {
  const { path } = await params;
  return proxy(req, path.join('/'));
}
export async function PATCH(req: NextRequest, { params }: Params) {
  const { path } = await params;
  return proxy(req, path.join('/'));
}

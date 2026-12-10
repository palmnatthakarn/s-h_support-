import { timingSafeEqual } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { GOOGLE_STATE_COOKIE, publicOrigin, setLoginCookies, type LoginResult } from '@/lib/authCookies';

const BACKEND_URL = process.env.BACKEND_URL ?? 'http://localhost:3000';

const sameState = (a: string, b: string) =>
  a.length > 0 && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

// GET /api/google/callback?code&state — Google sends the browser back here after the account picker
export async function GET(req: NextRequest) {
  const origin = publicOrigin(req);
  const back = (msg: string) => {
    const r = NextResponse.redirect(`${origin}/login?error=${encodeURIComponent(msg)}`);
    r.cookies.set(GOOGLE_STATE_COOKIE, '', { maxAge: 0, path: '/api/google' });
    return r;
  };

  const q = req.nextUrl.searchParams;
  if (q.get('error')) return back('ยกเลิกการเข้าสู่ระบบด้วย Google');
  const code = q.get('code') ?? '';
  const state = q.get('state') ?? '';
  if (!code || !sameState(state, req.cookies.get(GOOGLE_STATE_COOKIE)?.value ?? '')) {
    return back('ลิงก์เข้าสู่ระบบหมดอายุ กดปุ่ม Google ใหม่อีกครั้ง');
  }

  const res = await fetch(new URL('/api/v1/auth/google', BACKEND_URL), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, redirectUri: `${origin}/api/google/callback` }),
    cache: 'no-store',
  }).catch(() => null);
  if (!res) return back('ติดต่อระบบหลังบ้านไม่ได้ ลองใหม่อีกครั้ง');
  const data = (await res.json().catch(() => ({}))) as Partial<LoginResult> & { error?: string };
  if (!res.ok || !data.token || !data.user) return back(data.error ?? 'เข้าสู่ระบบไม่สำเร็จ');

  const ok = NextResponse.redirect(`${origin}/`);
  setLoginCookies(ok, data as LoginResult);
  ok.cookies.set(GOOGLE_STATE_COOKIE, '', { maxAge: 0, path: '/api/google' });
  return ok;
}

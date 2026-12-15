import { NextRequest, NextResponse } from 'next/server';
import { jwtVerify } from 'jose';
import { publicOrigin } from '@/lib/authCookies';

const JWT_SECRET = new TextEncoder().encode(process.env.JWT_SECRET ?? '');

// Route → required permission key
const ROUTE_PERMISSIONS: Record<string, string> = {
  '/monitor': 'monitor',
  '/auto-resolve': 'auto-resolve',
  '/groups': 'groups',
  '/oas': 'oas',
  '/employees': 'employees',
  '/summaries': 'summaries',
  '/kpi': 'kpi',
  '/issue-categories': 'issue-categories',
  '/conversations': 'conversations',
  '/settings': 'settings',
  '/users': 'users',
  '/permission-groups': 'permission-groups',
  // ตั้งค่าทีม (บทบาท/ฝ่าย/SLA) ต้องมีสิทธิ์ team-settings — ต้องอยู่ก่อน '/tasks' เพราะเช็กตามลำดับ
  '/tasks/team': 'team-settings',
  '/tasks/departments': 'team-settings',
  '/tasks': 'tasks',
};

// Redirects use the address the visitor opened (the Funnel URL), not the local http://localhost:3000
// the tunnel forwards to — otherwise a logged-out visitor lands on https://localhost:3000/login.
export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Allow login page and all API routes (proxy handles its own logic)
  if (pathname === '/login' || pathname.startsWith('/api/')) {
    return NextResponse.next();
  }

  const token = req.cookies.get('auth-token')?.value;

  if (!token) {
    return NextResponse.redirect(new URL('/login', publicOrigin(req)));
  }

  try {
    const { payload } = await jwtVerify(token, JWT_SECRET);
    const user = payload as { isSuperAdmin?: boolean; permissions?: string[] };

    // Superadmin bypasses all permission checks
    if (user.isSuperAdmin) return NextResponse.next();

    const permissions = user.permissions ?? [];

    // Check if this route requires a specific permission
    for (const [routePrefix, permKey] of Object.entries(ROUTE_PERMISSIONS)) {
      if (pathname === routePrefix || pathname.startsWith(routePrefix + '/')) {
        if (!permissions.includes(permKey)) {
          return NextResponse.redirect(new URL('/', publicOrigin(req)));
        }
        break;
      }
    }

    return NextResponse.next();
  } catch {
    // Token invalid or expired — clear cookies and redirect to login
    const response = NextResponse.redirect(new URL('/login', publicOrigin(req)));
    response.cookies.delete('auth-token');
    response.cookies.delete('user-info');
    return response;
  }
}

export const config = {
  // The phone fetches the manifest and icons without a login cookie: they must not redirect to /login
  matcher: ['/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|pwa-icon/).*)'],
};

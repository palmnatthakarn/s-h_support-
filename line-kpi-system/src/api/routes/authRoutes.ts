import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { AdminUser, getEffectivePermissions, type IAdminUser } from '../../models/AdminUser';
import { PermissionGroup } from '../../models/PermissionGroup';
import { config } from '../../config';
import { jwtAuth } from '../middleware/jwtAuth';
import { Employee } from '../../models/Employee';
import { groupScope } from '../../services/GroupScope';

export const authRoutes = Router();

/** Signs the session JWT for a user who has proved who they are (password or Google). */
async function issueLogin(user: IAdminUser) {
  const group = user.groupId ? await PermissionGroup.findById(user.groupId) : null;
  const permissions = getEffectivePermissions(user, group);
  const payload = {
    sub: (user._id as unknown as { toString(): string }).toString(),
    username: user.username,
    displayName: user.displayName,
    isSuperAdmin: user.isSuperAdmin,
    permissions,
  };
  const token = jwt.sign(payload, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn as jwt.SignOptions['expiresIn'],
  });
  return {
    token,
    user: {
      username: user.username,
      displayName: user.displayName,
      isSuperAdmin: user.isSuperAdmin,
      permissions,
    },
  };
}

const googleEnabled = () => Boolean(config.google.clientId && config.google.clientSecret);

// GET /api/v1/auth/google/config — public: is the Google button on, and which client to send people to
authRoutes.get('/google/config', (_req: Request, res: Response) => {
  res.json(googleEnabled() ? { enabled: true, clientId: config.google.clientId } : { enabled: false });
});

/** Reads the claims of an ID token that came straight from Google's token endpoint over TLS. */
function idTokenClaims(idToken: string): Record<string, unknown> | null {
  const part = idToken.split('.')[1];
  if (!part) return null;
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

// POST /api/v1/auth/google — body { code, redirectUri }: swaps the code with Google (the client
// secret never leaves this server), then signs in the active user whose email matches.
authRoutes.post('/google', async (req: Request, res: Response) => {
  try {
    if (!googleEnabled()) {
      res.status(404).json({ error: 'ยังไม่ได้เปิดล็อกอินด้วย Google' });
      return;
    }
    const { code, redirectUri } = req.body as { code?: unknown; redirectUri?: unknown };
    if (typeof code !== 'string' || !code || code.length > 2000
      || typeof redirectUri !== 'string' || !/^https?:\/\/[^/]+\/api\/google\/callback$/.test(redirectUri)) {
      res.status(400).json({ error: 'code and redirectUri are required' });
      return;
    }

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: config.google.clientId,
        client_secret: config.google.clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const tokenData = (await tokenRes.json().catch(() => ({}))) as { id_token?: string; error?: string };
    if (!tokenRes.ok || !tokenData.id_token) {
      console.warn('[authRoutes] google token exchange failed:', tokenRes.status, tokenData.error ?? '');
      res.status(401).json({ error: 'Google ปฏิเสธการเข้าสู่ระบบ ลองใหม่อีกครั้ง' });
      return;
    }

    const claims = idTokenClaims(tokenData.id_token);
    const email = typeof claims?.email === 'string' ? claims.email.toLowerCase() : '';
    const issOk = claims?.iss === 'https://accounts.google.com' || claims?.iss === 'accounts.google.com';
    const expOk = typeof claims?.exp === 'number' && claims.exp * 1000 > Date.now();
    if (!claims || !issOk || claims.aud !== config.google.clientId || !expOk || !email) {
      res.status(401).json({ error: 'ข้อมูลจาก Google ไม่ถูกต้อง' });
      return;
    }
    if (claims.email_verified !== true) {
      res.status(401).json({ error: 'อีเมลนี้ยังไม่ได้ยืนยันกับ Google' });
      return;
    }

    const user = await AdminUser.findOne({ email });
    if (!user || !user.isActive) {
      console.warn('[authRoutes] google login refused: email not registered or inactive');
      res.status(403).json({ error: `อีเมล ${email} ยังไม่มีสิทธิ์เข้าระบบ ให้แอดมินเพิ่มอีเมลนี้ในหน้า "ผู้ใช้งาน"` });
      return;
    }

    res.json(await issueLogin(user));
  } catch (err) {
    console.error('[authRoutes] google login error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/v1/auth/login
authRoutes.post('/login', async (req: Request, res: Response) => {
  try {
    const { username, password } = req.body as { username?: string; password?: string };

    if (!username || !password) {
      res.status(400).json({ error: 'username and password are required' });
      return;
    }

    const user = await AdminUser.findOne({ username: username.toLowerCase().trim() });

    if (!user || !user.isActive) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    const passwordMatch = await bcrypt.compare(password, user.passwordHash);
    if (!passwordMatch) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    res.json(await issueLogin(user));
  } catch (err) {
    console.error('[authRoutes] login error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/v1/auth/logout — stateless, cookie cleared by frontend proxy
authRoutes.post('/logout', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

// GET /api/v1/auth/me — requires valid JWT
authRoutes.get('/me', jwtAuth, async (req: Request, res: Response) => {
  try {
    const user = await AdminUser.findById(req.adminUser!.sub).select('-passwordHash');
    if (!user || !user.isActive) {
      res.status(401).json({ error: 'User not found or inactive' });
      return;
    }

    const group = user.groupId
      ? await PermissionGroup.findById(user.groupId)
      : null;

    const permissions = getEffectivePermissions(user, group);

    // Which LINE groups this login sees (plan 043) — drives the "ask an admin to link you" banner
    const scope = await groupScope(req);
    const emp = user.employeeId ? await Employee.findById(user.employeeId).select('name').lean() : null;
    res.json({
      username: user.username,
      displayName: user.displayName,
      isSuperAdmin: user.isSuperAdmin,
      permissions,
      groupAccess: scope === null ? 'all' : scope.length ? 'some' : 'none',
      employeeName: emp?.name ?? null,
    });
  } catch (err) {
    console.error('[authRoutes] me error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

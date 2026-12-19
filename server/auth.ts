import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db.ts';

export type UserRole =
  | 'admin'
  | 'lead_researcher'
  | 'researcher'
  | 'reviewer'
  | 'sales_manager'
  | 'viewer';

export interface AuthenticatedUser {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
}

export interface AuthedRequest extends Request {
  user?: AuthenticatedUser;
}

const SESSION_SECRET =
  process.env.SESSION_SECRET ||
  crypto.createHmac('sha256', 'ita-imi-local-key').update(process.cwd()).digest('hex');

export function signAuthToken(user: AuthenticatedUser): string {
  const payload = Buffer.from(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      role: user.role,
      exp: Date.now() + 1000 * 60 * 60 * 12,
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyAuthToken(token: string): { sub: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sub?: string;
      exp?: number;
    };
    if (!parsed.sub || !parsed.exp || parsed.exp < Date.now()) return null;
    return { sub: parsed.sub };
  } catch {
    return null;
  }
}

export function requireAuth(allowedRoles?: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const header = req.headers.authorization;
    if (!header || !header.toLowerCase().startsWith('bearer ')) {
      res.status(401).json({ error: { code: 'HTTP_401', message: 'Missing Bearer authentication token.' } });
      return;
    }
    const token = header.slice(7).trim();
    const verified = verifyAuthToken(token);
    if (!verified) {
      res.status(401).json({ error: { code: 'HTTP_401', message: 'Invalid or expired session token.' } });
      return;
    }

    const user = db
      .prepare('SELECT id, email, full_name, role, is_active FROM app_users WHERE id = ? AND is_active = 1')
      .get(verified.sub) as (AuthenticatedUser & { is_active: number }) | undefined;

    if (!user) {
      res.status(403).json({ error: { code: 'HTTP_403', message: 'User account is inactive or missing.' } });
      return;
    }

    if (allowedRoles && !allowedRoles.includes(user.role)) {
      res.status(403).json({ error: { code: 'HTTP_403', message: 'Insufficient role permissions.' } });
      return;
    }

    req.user = {
      id: user.id,
      email: user.email,
      full_name: user.full_name,
      role: user.role,
    };
    next();
  };
}

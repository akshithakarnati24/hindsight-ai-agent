import crypto from 'node:crypto';
import { getDb } from './db.ts';

export interface AuthUser {
  id: string;
  organization_id: string;
  full_name: string;
  email: string;
  role: 'admin' | 'investigator' | 'viewer';
  department: string | null;
  created_at: string;
}

export function hashPassword(password: string): { hash: string; salt: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

export function verifyPassword(password: string, salt: string, hash: string): boolean {
  try {
    const candidate = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hash, 'hex');
    return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
  } catch {
    return false;
  }
}

const SESSION_DAYS = 7;

export function createSession(userId: string): string {
  const db = getDb();
  const token = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
    token,
    userId,
    now.toISOString(),
    expires.toISOString(),
  );
  return token;
}

export function getSessionUser(token: string | null | undefined): AuthUser | null {
  if (!token) return null;
  const db = getDb();
  const row = db
    .prepare(
      `SELECT p.id, p.organization_id, p.full_name, p.email, p.role, p.department, p.created_at
       FROM sessions s JOIN profiles p ON p.id = s.user_id
       WHERE s.token = ? AND s.expires_at > ?`,
    )
    .get(token, new Date().toISOString()) as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    id: String(row.id),
    organization_id: String(row.organization_id),
    full_name: String(row.full_name),
    email: String(row.email),
    role: row.role as AuthUser['role'],
    department: row.department === null ? null : String(row.department),
    created_at: String(row.created_at),
  };
}

export function deleteSession(token: string): void {
  getDb().prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

export function login(email: string, password: string): { token: string; user: AuthUser } | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT p.id, p.organization_id, p.full_name, p.email, p.role, p.department, p.created_at, c.password_hash, c.password_salt
       FROM profiles p JOIN local_credentials c ON c.user_id = p.id
       WHERE lower(p.email) = lower(?)`,
    )
    .get(email.trim()) as Record<string, unknown> | undefined;
  if (!row) return null;
  if (!verifyPassword(password, String(row.password_salt), String(row.password_hash))) return null;
  const token = createSession(String(row.id));
  const user: AuthUser = {
    id: String(row.id),
    organization_id: String(row.organization_id),
    full_name: String(row.full_name),
    email: String(row.email),
    role: row.role as AuthUser['role'],
    department: row.department === null ? null : String(row.department),
    created_at: String(row.created_at),
  };
  return { token, user };
}

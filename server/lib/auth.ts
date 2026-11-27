import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { getJson } from './store.js';

export type User = { id: string; username: string; displayName: string; passwordHash: string; createdAt: number; avatarUrl?: string };
const COOKIE = 'nixora_session';
const MAX_AGE = 60 * 60 * 24 * 14;

function secret() {
  const key = process.env.ABLY_API_KEY || '';
  const split = key.indexOf(':');
  if (split < 1 || split === key.length - 1) throw new Error('Server signing key is not configured.');
  return key.slice(split + 1);
}
function sign(value: string) {
  return createHmac('sha256', secret()).update(value).digest('base64url');
}
export function hashPassword(password: string, salt = randomBytes(16).toString('hex')) {
  const hash = scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}
export function verifyPassword(password: string, salt: string, expected: string) {
  const actual = Buffer.from(hashPassword(password, salt).hash, 'hex');
  const target = Buffer.from(expected, 'hex');
  return actual.length === target.length && timingSafeEqual(actual, target);
}
export function setSession(res: any, userId: string) {
  const payload = Buffer.from(JSON.stringify({ uid: userId, exp: Math.floor(Date.now() / 1000) + MAX_AGE })).toString('base64url');
  const secure = process.env.VERCEL ? '; Secure' : '';
  res.setHeader('Set-Cookie', COOKIE + '=' + payload + '.' + sign(payload) + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + MAX_AGE + secure);
}
export function clearSession(res: any) {
  res.setHeader('Set-Cookie', COOKIE + '=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' + (process.env.VERCEL ? '; Secure' : ''));
}
export async function currentUser(req: any): Promise<User | null> {
  const cookies = String(req.headers?.cookie || '').split(';').map((x: string) => x.trim());
  const item = cookies.find((x: string) => x.startsWith(COOKIE + '='));
  if (!item) return null;
  let value = '';
  try { value = decodeURIComponent(item.slice(COOKIE.length + 1)); } catch { return null; }
  const split = value.lastIndexOf('.');
  if (split < 1) return null;
  const payload = value.slice(0, split);
  const actual = Buffer.from(value.slice(split + 1));
  const expected = Buffer.from(sign(payload));
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed.uid || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return await getJson<User>('user:' + parsed.uid);
  } catch { return null; }
}
export function publicUser(user: User) {
  return { id: user.id, username: user.username, displayName: user.displayName, avatarUrl: user.avatarUrl || '' };
}

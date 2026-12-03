import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { getJson, redis } from './store.js';

export type User = { id: string; username: string; displayName: string; passwordHash: string; createdAt: number; avatarUrl?: string };
const COOKIE = 'nixora_session';
const MAX_AGE = 60 * 60 * 24 * 14;

const DEVICE_COOKIE = 'nixora_device';
const DEVICE_MAX_AGE = 60 * 60 * 24 * 365 * 10;

function appendCookie(res: any, cookie: string) {
  const current = res.getHeader?.('Set-Cookie');
  const cookies = Array.isArray(current) ? current.map(String) : current ? [String(current)] : [];
  cookies.push(cookie);
  res.setHeader('Set-Cookie', cookies);
}

function readCookie(req: any, name: string): string {
  const item = String(req.headers?.cookie || '').split(';').map((part: string) => part.trim())
    .find((part: string) => part.startsWith(name + '='));
  if (!item) return '';
  try { return decodeURIComponent(item.slice(name.length + 1)); } catch { return ''; }
}

/**
 * Persistent, opaque browser-profile identifier. Logout deliberately does not
 * clear this cookie. It is not a hardware fingerprint and can be reset by
 * clearing browser data or using another browser/profile.
 */
export function getOrCreateDeviceToken(req: any, res: any): string {
  const stored = readCookie(req, DEVICE_COOKIE);
  const dot = stored.indexOf('.');
  if (dot > 0) {
    const token = stored.slice(0, dot);
    const supplied = Buffer.from(stored.slice(dot + 1));
    const expected = Buffer.from(sign('device:' + token));
    if (/^[a-f0-9]{64}$/.test(token) && supplied.length === expected.length && timingSafeEqual(supplied, expected)) {
      return token;
    }
  }

  const token = randomBytes(32).toString('hex');
  const value = token + '.' + sign('device:' + token);
  const secure = process.env.VERCEL ? '; Secure' : '';
  appendCookie(res, DEVICE_COOKIE + '=' + encodeURIComponent(value) + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + DEVICE_MAX_AGE + secure);
  return token;
}

function deviceAccountKey(token: string): string {
  return 'nixora:device-account:v1:' + createHash('sha256').update(token).digest('hex');
}

function deviceRegistrationLockKey(token: string): string {
  return 'nixora:device-register-lock:v1:' + createHash('sha256').update(token).digest('hex');
}

export async function getDeviceAccountId(token: string): Promise<string | null> {
  const value = await redis(['GET', deviceAccountKey(token)]);
  return typeof value === 'string' && value ? value : null;
}

export async function bindDeviceToAccount(token: string, userId: string): Promise<boolean> {
  const result = await redis(['SET', deviceAccountKey(token), userId, 'NX']);
  if (result === 'OK') return true;
  return (await getDeviceAccountId(token)) === userId;
}

export async function acquireDeviceRegistrationLock(token: string): Promise<string | null> {
  const lockToken = randomBytes(16).toString('hex');
  const result = await redis(['SET', deviceRegistrationLockKey(token), lockToken, 'NX', 'EX', 30]);
  return result === 'OK' ? lockToken : null;
}

export async function releaseDeviceRegistrationLock(token: string, lockToken: string): Promise<void> {
  const script = "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end";
  await redis(['EVAL', script, 1, deviceRegistrationLockKey(token), lockToken]);
}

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
  appendCookie(res, COOKIE + '=' + payload + '.' + sign(payload) + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + MAX_AGE + secure);
}
export function clearSession(res: any) {
  appendCookie(res, COOKIE + '=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' + (process.env.VERCEL ? '; Secure' : ''));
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


// Guri Learn uses its own school-account namespace and cookie. This deliberately
// remains separate from the legacy Nixora device-bound messenger session.
const SCHOOL_COOKIE = 'gurilearn_session';
const SCHOOL_MAX_AGE = 60 * 60 * 24 * 7;

export type SchoolAccount = {
  id: string;
  username: string;
  displayName: string;
  role: 'student' | 'teacher' | 'admin';
  batchId: string;
  rollNumber: string;
  passwordHash: string;
  createdAt: number;
  lastLoginAt?: number;
  mustChangePassword: boolean;
  disabled?: boolean;
};

function readNamedCookie(req: any, name: string): string {
  const item = String(req.headers?.cookie || '').split(';').map((part: string) => part.trim())
    .find((part: string) => part.startsWith(name + '='));
  if (!item) return '';
  try { return decodeURIComponent(item.slice(name.length + 1)); } catch { return ''; }
}

export function setSchoolSession(res: any, userId: string) {
  const payload = Buffer.from(JSON.stringify({
    uid: userId,
    exp: Math.floor(Date.now() / 1000) + SCHOOL_MAX_AGE,
  })).toString('base64url');
  const secure = process.env.VERCEL ? '; Secure' : '';
  appendCookie(
    res,
    SCHOOL_COOKIE + '=' + encodeURIComponent(payload + '.' + sign(payload))
      + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + SCHOOL_MAX_AGE + secure,
  );
}

export function clearSchoolSession(res: any) {
  appendCookie(
    res,
    SCHOOL_COOKIE + '=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'
      + (process.env.VERCEL ? '; Secure' : ''),
  );
}

export async function currentSchoolAccount(req: any): Promise<SchoolAccount | null> {
  const value = readNamedCookie(req, SCHOOL_COOKIE);
  const split = value.lastIndexOf('.');
  if (split < 1) return null;
  const payload = value.slice(0, split);
  const actual = Buffer.from(value.slice(split + 1));
  const expected = Buffer.from(sign(payload));
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed.uid || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    const account = await getJson<SchoolAccount>('school:user:' + parsed.uid);
    if (!account || account.disabled) return null;
    return account;
  } catch {
    return null;
  }
}

export function publicSchoolAccount(account: SchoolAccount) {
  return {
    id: account.id,
    username: account.username,
    displayName: account.displayName,
    role: account.role,
    batchId: account.batchId || '',
    rollNumber: account.rollNumber || '',
    mustChangePassword: Boolean(account.mustChangePassword),
  };
}

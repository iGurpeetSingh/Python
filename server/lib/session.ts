import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

const COOKIE = 'nixora_session';
const MAX_AGE = 60 * 60 * 24 * 30;

function keySecret(): string {
  const key = process.env.ABLY_API_KEY || '';
  const split = key.indexOf(':');
  if (split < 1 || split === key.length - 1) throw new Error('ABLY_API_KEY is missing or invalid.');
  return key.slice(split + 1);
}

function signature(id: string): string {
  return createHmac('sha256', keySecret()).update(id).digest('base64url');
}

function cookieValue(header: string | undefined): string | null {
  const entry = (header || '').split(';').map((value) => value.trim()).find((value) => value.startsWith(COOKIE + '='));
  return entry ? decodeURIComponent(entry.slice(COOKIE.length + 1)) : null;
}

function validId(value: string | null): string | null {
  if (!value) return null;
  const split = value.lastIndexOf('.');
  if (split < 1) return null;
  const id = value.slice(0, split);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const actual = Buffer.from(value.slice(split + 1));
  const expected = Buffer.from(signature(id));
  if (actual.length !== expected.length) return null;
  return timingSafeEqual(actual, expected) ? id : null;
}

export function getOrCreateSession(req: any, res: any) {
  const existing = validId(cookieValue(req.headers?.cookie));
  const id = existing || randomUUID();
  if (!existing) {
    const secure = process.env.VERCEL ? '; Secure' : '';
    res.setHeader('Set-Cookie',
      COOKIE + '=' + encodeURIComponent(id + '.' + signature(id)) +
      '; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + MAX_AGE + secure);
  }
  return {
    clientId: 'nixora_' + id.replace(/-/g, ''),
    displayName: 'Guest-' + id.slice(0, 4).toUpperCase(),
  };
}

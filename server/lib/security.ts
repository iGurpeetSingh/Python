import { createHash, timingSafeEqual } from 'node:crypto';
import { redis } from './store.js';

const RATE_LIMIT_SCRIPT = [
  "local current = redis.call('INCR', KEYS[1])",
  "if current == 1 then redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1])) end",
  "local ttl = redis.call('TTL', KEYS[1])",
  "return { current, ttl }",
].join('\n');

function clientIp(req: any): string {
  const realIp = String(req.headers?.['x-real-ip'] || '').trim();
  if (realIp && realIp.length <= 64) return realIp;
  const forwarded = String(req.headers?.['x-forwarded-for'] || '');
  const parts = forwarded.split(',').map((part) => part.trim()).filter(Boolean);
  const candidate = parts[parts.length - 1] || 'unknown';
  return candidate.length <= 64 ? candidate : 'unknown';
}

function rateLimitKey(scope: string, req: any, identity = '', keyMode: 'ip' | 'identity' | 'ip-identity' = 'ip-identity'): string {
  const source = keyMode === 'identity'
    ? [scope, identity].join('|')
    : keyMode === 'ip' ? [scope, clientIp(req)].join('|') : [scope, clientIp(req), identity].join('|');
  const digest = createHash('sha256').update(source).digest('hex');
  return 'nixora:rate-limit:' + scope + ':' + digest;
}

export async function enforceRateLimit(
  req: any,
  res: any,
  options: { scope: string; limit: number; windowSeconds: number; identity?: string; keyMode?: 'ip' | 'identity' | 'ip-identity' },
): Promise<boolean> {
  const key = rateLimitKey(options.scope, req, options.identity || '', options.keyMode || 'ip-identity');
  try {
    const result = await redis(['EVAL', RATE_LIMIT_SCRIPT, 1, key, options.windowSeconds]);
    const count = Array.isArray(result) ? Number(result[0]) : Number(result);
    const ttl = Math.max(1, Array.isArray(result) ? Number(result[1]) : options.windowSeconds);
    if (!Number.isFinite(count)) throw new Error('Rate limit counter returned an invalid value.');
    const remaining = Math.max(0, options.limit - count);
    res.setHeader('RateLimit-Limit', String(options.limit));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(ttl));
    if (count > options.limit) {
      res.setHeader('Retry-After', String(ttl));
      res.status(429).json({ error: 'Too many requests. Please try again later.' });
      return false;
    }
    return true;
  } catch (error) {
    console.error('Nixora rate limiter unavailable:', error);
    res.status(503).json({ error: 'Security checks are temporarily unavailable. Please retry shortly.' });
    return false;
  }
}

export async function clearRateLimit(req: any, scope: string, identity = '', keyMode: 'ip' | 'identity' | 'ip-identity' = 'ip-identity'): Promise<void> {
  await redis(['DEL', rateLimitKey(scope, req, identity, keyMode)]);
}

export function checkBodySize(req: any, res: any, maxBytes: number): boolean {
  const headerLength = Number(req.headers?.['content-length'] || 0);
  if (Number.isFinite(headerLength) && headerLength > maxBytes) {
    res.status(413).json({ error: 'Request body is too large.' });
    return false;
  }
  let actualLength = 0;
  try {
    const body = req.body;
    if (body === undefined || body === null) actualLength = 0;
    else if (Buffer.isBuffer(body)) actualLength = body.length;
    else if (typeof body === 'string') actualLength = Buffer.byteLength(body, 'utf8');
    else actualLength = Buffer.byteLength(JSON.stringify(body), 'utf8');
  } catch {
    res.status(400).json({ error: 'Invalid request body.' });
    return false;
  }
  if (actualLength > maxBytes) {
    res.status(413).json({ error: 'Request body is too large.' });
    return false;
  }
  return true;
}

export function isPlainObject(value: unknown): value is Record<string, any> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !Buffer.isBuffer(value);
}

export function safeSecretMatch(provided: unknown, expected: string): boolean {
  const left = Buffer.from(String(provided || ''));
  const right = Buffer.from(expected || '');
  return Boolean(expected) && left.length === right.length && timingSafeEqual(left, right);
}

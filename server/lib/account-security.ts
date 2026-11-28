import { randomBytes } from 'node:crypto';
import { hashPassword, type User } from './auth.js';
import { getJson, redis, setJson } from './store.js';
import { isNixoraOwner } from './owner.js';

type StoredAccount = User & {
  lastLoginAt?: number;
  passwordResetAt?: number;
};

const USER_ID_PATTERN = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export function accountUid(userId: string, owner = false): string {
  const compact = userId.replace(/-/g, '').toUpperCase();
  return (owner ? 'OWN-' : 'USR-') + compact;
}

export function userIdFromAccountUid(value: string): string | null {
  const match = String(value || '').trim().match(/^(?:OWN|USR)-([a-f0-9]{32})$/i);
  if (!match) return null;
  const hex = match[1].toLowerCase();
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}

export async function resetAccountPasswordForOwner(
  ownerId: string,
  targetUserId: string,
  source: 'owner-ai' | 'owner-dashboard',
) {
  if (!isNixoraOwner(ownerId)) throw new Error('Only the authenticated Nixora owner can reset account passwords.');
  if (!USER_ID_PATTERN.test(targetUserId)) throw new Error('Invalid account UID.');

  const target = await getJson<StoredAccount>('user:' + targetUserId);
  if (!target || target.id !== targetUserId) throw new Error('Account not found.');

  const rateKey = 'nixora:password-reset-limit:v1:' + targetUserId;
  const count = Number(await redis(['INCR', rateKey]));
  if (!Number.isFinite(count)) throw new Error('Password reset rate limit is unavailable.');
  if (count === 1) await redis(['EXPIRE', rateKey, 900]);
  if (count > 3) throw new Error('इस अकाउंट का Password Reset limit पूरा हो गया है। 15 मिनट बाद कोशिश करें।');

  const lockKey = 'nixora:password-reset-lock:v1:' + targetUserId;
  const lockToken = randomBytes(16).toString('hex');
  const lockResult = await redis(['SET', lockKey, lockToken, 'NX', 'EX', 30]);
  if (lockResult !== 'OK') throw new Error('इस अकाउंट का Password Reset पहले से चल रहा है। थोड़ी देर बाद कोशिश करें।');

  try {
    // Read again after acquiring the lock so a concurrent reset cannot overwrite
    // a newer password with a stale account record.
    const latest = await getJson<StoredAccount>('user:' + targetUserId);
    if (!latest || latest.id !== targetUserId) throw new Error('Account not found.');

    const now = Date.now();
    const temporaryPassword = randomBytes(18).toString('base64url');
    const password = hashPassword(temporaryPassword);
    const sessionVersion = Math.max(0, Math.floor(Number(latest.sessionVersion) || 0)) + 1;
    await setJson('user:' + targetUserId, {
      ...latest,
      passwordHash: password.salt + ':' + password.hash,
      sessionVersion,
      mustChangePassword: true,
      temporaryPasswordExpiresAt: now + 30 * 60 * 1000,
      temporaryPasswordUsedAt: null,
      passwordChangedAt: now,
      passwordResetAt: now,
    });

    // The audit record never contains the temporary password or its hash.
    try {
      await redis(['LPUSH', 'nixora:audit:password-reset:v1', JSON.stringify({
        actorId: ownerId,
        targetId: targetUserId,
        source,
        createdAt: now,
      })]);
      await redis(['LTRIM', 'nixora:audit:password-reset:v1', 0, 499]);
    } catch (auditError) {
      console.error('Password reset audit write failed:', auditError);
    }

    return {
      userId: targetUserId,
      uid: accountUid(targetUserId, isNixoraOwner(targetUserId)),
      username: latest.username,
      displayName: latest.displayName,
      temporaryPassword,
      expiresAt: now + 30 * 60 * 1000,
      mustChangePassword: true,
    };
  } finally {
    const release = "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end";
    await redis(['EVAL', release, 1, lockKey, lockToken]).catch(() => undefined);
  }
}

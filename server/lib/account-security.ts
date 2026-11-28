import { randomBytes } from 'node:crypto';
import { hashPassword, type User } from './auth.js';
import { compareAndSetJson, getJson, redis } from './store.js';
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

  const lockKey = 'nixora:account-security-lock:v1:' + targetUserId;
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
    const updated: StoredAccount = {
      ...latest,
      passwordHash: password.salt + ':' + password.hash,
      sessionVersion,
      mustChangePassword: true,
      temporaryPasswordExpiresAt: now + 30 * 60 * 1000,
      temporaryPasswordUsedAt: null,
      passwordChangedAt: now,
      passwordResetAt: now,
    };
    const saved = await compareAndSetJson('user:' + targetUserId, latest, updated);
    if (!saved) throw new Error('Account security changed at the same time. Please retry the password reset.');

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


export type AccountModerationStatus = 'active' | 'restricted' | 'suspended' | 'removed';

export async function moderateAccountForOwner(
  ownerId: string,
  targetUserId: string,
  status: AccountModerationStatus,
  reason: string,
) {
  if (!isNixoraOwner(ownerId)) throw new Error('Only the authenticated Nixora owner can manage member access.');
  if (!USER_ID_PATTERN.test(targetUserId)) throw new Error('Invalid account ID.');
  if (targetUserId === ownerId) throw new Error('Owner account cannot be restricted, suspended or removed.');
  if (!['active', 'restricted', 'suspended', 'removed'].includes(status)) throw new Error('Invalid moderation action.');

  const cleanReason = String(reason || '').trim().replace(/[\\u0000-\\u001f\\u007f]/g, ' ').replace(/\\s+/g, ' ').slice(0, 200);
  if (status !== 'active' && cleanReason.length < 3) {
    throw new Error('Restriction, suspension or removal के लिए कम से कम 3 characters का reason जरूरी है।');
  }

  const ownerRateKey = 'nixora:member-moderation-limit:v1:' + ownerId;
  const ownerCount = Number(await redis(['INCR', ownerRateKey]));
  if (!Number.isFinite(ownerCount)) throw new Error('Member moderation rate limit is unavailable.');
  if (ownerCount === 1) await redis(['EXPIRE', ownerRateKey, 900]);
  if (ownerCount > 50) throw new Error('बहुत अधिक admin actions किए गए हैं। 15 मिनट बाद कोशिश करें।');

  const lockKey = 'nixora:account-security-lock:v1:' + targetUserId;
  const lockToken = randomBytes(16).toString('hex');
  const acquired = await redis(['SET', lockKey, lockToken, 'NX', 'EX', 30]);
  if (acquired !== 'OK') throw new Error('इस member पर दूसरा security action चल रहा है। थोड़ी देर बाद कोशिश करें।');

  try {
    const latest = await getJson<StoredAccount>('user:' + targetUserId);
    if (!latest || latest.id !== targetUserId) throw new Error('Member account not found.');
    const currentStatus = latest.accountStatus || 'active';
    if (currentStatus === status) {
      throw new Error('यह account पहले से ' + status + ' status में है।');
    }

    const now = Date.now();
    const updated: StoredAccount = {
      ...latest,
      accountStatus: status,
      moderationReason: status === 'active' ? '' : cleanReason,
      moderatedAt: now,
      moderatedBy: ownerId,
      sessionVersion: Math.max(0, Math.floor(Number(latest.sessionVersion) || 0)) + 1,
    };
    const saved = await compareAndSetJson('user:' + targetUserId, latest, updated);
    if (!saved) throw new Error('Member account changed during moderation. Please retry.');

    try {
      await redis(['LPUSH', 'nixora:audit:member-moderation:v1', JSON.stringify({
        actorId: ownerId,
        targetId: targetUserId,
        previousStatus: currentStatus,
        nextStatus: status,
        reason: status === 'active' ? 'Restored by owner' : cleanReason,
        createdAt: now,
      })]);
      await redis(['LTRIM', 'nixora:audit:member-moderation:v1', 0, 999]);
    } catch (auditError) {
      console.error('Member moderation audit write failed:', auditError);
    }

    return {
      userId: targetUserId,
      username: updated.username,
      displayName: updated.displayName,
      accountStatus: status,
      moderationReason: updated.moderationReason || '',
      moderatedAt: now,
      sessionVersion: updated.sessionVersion,
    };
  } finally {
    const release = "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end";
    await redis(['EVAL', release, 1, lockKey, lockToken]).catch(() => undefined);
  }
}

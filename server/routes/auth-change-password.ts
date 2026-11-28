import { currentUser, hashPassword, publicUser, setSession, verifyPassword, type User } from '../lib/auth.js';
import { compareAndSetJson, getJson } from '../lib/store.js';
import { checkBodySize, enforceRateLimit, isPlainObject } from '../lib/security.js';

type StoredAccount = User & {
  mustChangePassword?: boolean;
  temporaryPasswordUsedAt?: number | null;
};

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }
  if (!checkBodySize(req, res, 2048) || !isPlainObject(req.body)) {
    if (!res.headersSent) res.status(400).json({ error: 'Invalid password update request.' });
    return;
  }

  try {
    const user = await currentUser(req, { allowPasswordChangeRequired: true });
    if (!user) return res.status(401).json({ error: 'Your login session is no longer valid. Please log in again.' });
    if (!await enforceRateLimit(req, res, { scope: 'password-change-ip', limit: 20, windowSeconds: 900 })) return;
    if (!await enforceRateLimit(req, res, { scope: 'password-change-user', identity: user.id, keyMode: 'identity', limit: 5, windowSeconds: 900 })) return;

    if (user.mustChangePassword !== true) {
      return res.status(409).json({ error: 'There is no pending temporary-password change for this account.' });
    }
    if (!Number(user.temporaryPasswordUsedAt)) {
      return res.status(403).json({ error: 'Log in with the temporary password before choosing a new password.' });
    }
    if (Number(user.temporaryPasswordExpiresAt || 0) < Date.now()) {
      return res.status(401).json({ error: 'Temporary password expired. Ask the Nixora owner to reset it again.' });
    }

    const password = String(req.body.password || '');
    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({ error: 'New password must be 8–128 characters.' });
    }

    const latest = await getJson<StoredAccount>('user:' + user.id);
    if (!latest || latest.id !== user.id
      || latest.mustChangePassword !== true
      || Number(latest.sessionVersion || 0) !== Number(user.sessionVersion || 0)) {
      return res.status(409).json({ error: 'Account security state changed. Please log in again.' });
    }

    const split = latest.passwordHash.indexOf(':');
    if (split > 0 && verifyPassword(password, latest.passwordHash.slice(0, split), latest.passwordHash.slice(split + 1))) {
      return res.status(400).json({ error: 'New password must be different from the temporary password.' });
    }

    const hashed = hashPassword(password);
    const sessionVersion = Math.max(0, Math.floor(Number(latest.sessionVersion) || 0)) + 1;
    const {
      temporaryPasswordExpiresAt: _expiresAt,
      temporaryPasswordUsedAt: _usedAt,
      ...accountWithoutTemporaryPasswordState
    } = latest;
    const updated: StoredAccount = {
      ...accountWithoutTemporaryPasswordState,
      passwordHash: hashed.salt + ':' + hashed.hash,
      passwordChangedAt: Date.now(),
      mustChangePassword: false,
      sessionVersion,
    };
    const saved = await compareAndSetJson('user:' + user.id, latest, updated);
    if (!saved) {
      return res.status(409).json({ error: 'Account security details changed. Ask the owner for a new reset if needed.' });
    }
    setSession(res, user.id, sessionVersion);
    res.setHeader('Cache-Control', 'no-store, private');
    return res.status(200).json({ ok: true, user: publicUser(updated) });
  } catch (error) {
    console.error('Required password change failed:', error);
    return res.status(503).json({ error: 'Password could not be updated. Please try again.' });
  }
}

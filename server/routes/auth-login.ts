import { compareAndSetJson, getJson } from '../lib/store.js';
import { recordMemberIndex } from '../lib/members.js';
import { bindDeviceToAccount, clearSession, getDeviceAccountId, getOrCreateDeviceToken, publicUser, setSession, verifyPassword, User } from '../lib/auth.js';
import { checkBodySize, clearRateLimit, enforceRateLimit, isPlainObject } from '../lib/security.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!checkBodySize(req, res, 4096) || !isPlainObject(req.body)) {
    if (!res.headersSent) res.status(400).json({ error: 'Invalid login request.' });
    return;
  }
  const username = String(req.body.username || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (!/^[a-z0-9_]{3,20}$/.test(username) || password.length < 1 || password.length > 128) {
    return res.status(400).json({ error: 'Enter a valid username and password.' });
  }

  try {
    if (!await enforceRateLimit(req, res, { scope: 'login-ip', limit: 60, windowSeconds: 900 })) return;
    if (!await enforceRateLimit(req, res, { scope: 'login-failed', identity: username, limit: 5, windowSeconds: 900 })) return;

    const index = await getJson<{ id: string }>('username:' + username);
    const user = index ? await getJson<User>('user:' + index.id) : null;
    const split = user?.passwordHash.indexOf(':') ?? -1;
    const valid = Boolean(
      user &&
      split > 0 &&
      verifyPassword(password, user.passwordHash.slice(0, split), user.passwordHash.slice(split + 1)),
    );
    if (!user || !valid) {
      return res.status(401).json({ error: 'Username or password is incorrect.' });
    }
    if (user.accountStatus === 'suspended' || user.accountStatus === 'removed') {
      clearSession(res);
      res.setHeader('Cache-Control', 'no-store, private');
      return res.status(403).json({
        error: user.accountStatus === 'removed'
          ? 'यह account Nixora से remove किया गया है। सहायता के लिए Owner से संपर्क करें।'
          : 'यह account फिलहाल suspended है। सहायता के लिए Owner से संपर्क करें।',
        code: 'ACCOUNT_ACCESS_DISABLED',
      });
    }
    if (user.mustChangePassword === true && Number(user.temporaryPasswordExpiresAt || 0) < Date.now()) {
      return res.status(401).json({ error: 'Temporary password expired. Please ask the Nixora owner to reset it again.' });
    }
    if (user.mustChangePassword === true && Number(user.temporaryPasswordUsedAt || 0) > 0) {
      return res.status(401).json({ error: 'Temporary password has already been used. Continue password setup in your existing session or ask the owner for a new reset.' });
    }

    const deviceToken = getOrCreateDeviceToken(req, res);
    let boundAccountId = await getDeviceAccountId(deviceToken);
    if (boundAccountId && boundAccountId !== user.id) {
      const boundUser = await getJson<User>('user:' + boundAccountId);
      return res.status(409).json({
        error: boundUser?.username
          ? 'यह browser @' + boundUser.username + ' account से linked है। उसी account से Login करें।'
          : 'यह browser पहले से दूसरे Nixora account से linked है। उसी account से Login करें।',
        code: 'DEVICE_ACCOUNT_MISMATCH',
      });
    }
    if (!boundAccountId) {
      await bindDeviceToAccount(deviceToken, user.id);
      boundAccountId = await getDeviceAccountId(deviceToken);
      if (boundAccountId !== user.id) {
        return res.status(409).json({
          error: 'यह browser दूसरे Nixora account से linked है। उसी account से Login करें।',
          code: 'DEVICE_ACCOUNT_MISMATCH',
        });
      }
    }

    // Re-read and atomically update the account. If an Owner reset the
    // password while this login was being verified, never write the stale
    // account snapshot back over the newer password hash or session version.
    const latestUser = await getJson<User>('user:' + user.id);
    if (!latestUser
      || latestUser.passwordHash !== user.passwordHash
      || Number(latestUser.sessionVersion || 0) !== Number(user.sessionVersion || 0)
      || latestUser.mustChangePassword !== user.mustChangePassword) {
      return res.status(409).json({ error: 'Account security details changed during login. Please use the latest password and try again.' });
    }
    if (latestUser.mustChangePassword === true && Number(latestUser.temporaryPasswordExpiresAt || 0) < Date.now()) {
      return res.status(401).json({ error: 'Temporary password expired. Please ask the Nixora owner to reset it again.' });
    }
    if (latestUser.mustChangePassword === true && Number(latestUser.temporaryPasswordUsedAt || 0) > 0) {
      return res.status(401).json({ error: 'Temporary password has already been used. Continue password setup in your existing session or ask the owner for a new reset.' });
    }

    await clearRateLimit(req, 'login-failed', username).catch((error) => {
      console.error('Login rate-limit reset failed:', error);
    });
    const now = Date.now();
    const refreshedUser = {
      ...latestUser,
      lastLoginAt: now,
      ...(latestUser.mustChangePassword === true ? { temporaryPasswordUsedAt: now } : {}),
    };
    const saved = await compareAndSetJson('user:' + user.id, latestUser, refreshedUser);
    if (!saved) {
      return res.status(409).json({ error: 'Account security details changed during login. Please use the latest password and try again.' });
    }
    await recordMemberIndex(user.id, user.createdAt);
    setSession(res, user.id, Number(refreshedUser.sessionVersion) || 0);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ user: publicUser(refreshedUser) });
  } catch (error) {
    console.error('Login error', error);
    return res.status(503).json({ error: 'Account storage is not ready. Please try again later.' });
  }
}

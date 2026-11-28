import { randomUUID } from 'node:crypto';
import {
  acquireDeviceRegistrationLock,
  bindDeviceToAccount,
  getDeviceAccountId,
  getOrCreateDeviceToken,
  hashPassword,
  publicUser,
  releaseDeviceRegistrationLock,
  setSession,
  User,
} from '../lib/auth.js';
import { addToSet, getJson, redis, setJson } from '../lib/store.js';
import { isNixoraOwner } from '../lib/owner.js';
import { recordMemberIndex } from '../lib/members.js';
import { checkBodySize, enforceRateLimit, isPlainObject } from '../lib/security.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!checkBodySize(req, res, 4096) || !isPlainObject(req.body)) {
    if (!res.headersSent) res.status(400).json({ error: 'Invalid registration request.' });
    return;
  }
  try {
    if (!await enforceRateLimit(req, res, { scope: 'register-ip', limit: 5, windowSeconds: 3600 })) return;
  } catch {
    return res.status(503).json({ error: 'Security checks are temporarily unavailable. Please retry shortly.' });
  }

  const username = String(req.body?.username || '').trim().toLowerCase();
  const displayName = String(req.body?.displayName || username).trim();
  const password = String(req.body?.password || '');
  if (!/^[a-z0-9_]{3,20}$/.test(username)) return res.status(400).json({ error: 'Username must be 3–20 characters: letters, numbers or underscore.' });
  if (!displayName || displayName.length > 32) return res.status(400).json({ error: 'Display name must be 1–32 characters.' });
  if (password.length < 8 || password.length > 128) return res.status(400).json({ error: 'Password must be 8–128 characters.' });

  let deviceToken = '';
  let lockToken: string | null = null;
  let usernameReserved = false;
  let userStored = false;
  let memberIndexed = false;
  let userId = '';

  try {
    deviceToken = getOrCreateDeviceToken(req, res);
    lockToken = await acquireDeviceRegistrationLock(deviceToken);
    if (!lockToken) {
      return res.status(409).json({ error: 'Account creation is already running in this browser. Please try again.' });
    }

    const existingAccountId = await getDeviceAccountId(deviceToken);
    if (existingAccountId) {
      const existingUser = await getJson<User>('user:' + existingAccountId);
      return res.status(409).json({
        error: existingUser?.username
          ? 'इस browser पर @' + existingUser.username + ' account पहले से बना हुआ है। नया account नहीं बनाया जा सकता। उसी account से Login करें।'
          : 'इस browser पर पहले ही account बनाया जा चुका है। कृपया अपने पुराने account से Login करें।',
        code: 'DEVICE_ACCOUNT_EXISTS',
      });
    }

    userId = randomUUID();
    const reservation = await redis(['SET', 'username:' + username, JSON.stringify({ id: userId }), 'NX']);
    if (reservation !== 'OK') return res.status(409).json({ error: 'This username is already taken.' });
    usernameReserved = true;

    const pass = hashPassword(password);
    const user: User = {
      id: userId,
      username,
      displayName,
      passwordHash: pass.salt + ':' + pass.hash,
      createdAt: Date.now(),
    };
    await setJson('user:' + userId, { ...user, lastLoginAt: user.createdAt });
    userStored = true;
    await recordMemberIndex(userId, user.createdAt);
    memberIndexed = true;

    if (isNixoraOwner(userId)) {
      await addToSet('user:' + userId + ':chats', 'agent:' + userId);
      await setJson('agent:' + userId, { id: 'agent:' + userId, kind: 'agent', title: 'My AI Agent', members: [userId], createdAt: Date.now(), agentEnabled: true });
    }

    if (!await bindDeviceToAccount(deviceToken, userId)) {
      throw new Error('This browser has already been linked to another Nixora account.');
    }

    setSession(res, userId, Number(user.sessionVersion) || 0);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(201).json({ user: publicUser(user) });
  } catch (error) {
    if (usernameReserved) {
      try { await redis(['DEL', 'username:' + username]); } catch { /* best-effort rollback */ }
    }
    if (userStored && userId) {
      try { await redis(['DEL', 'user:' + userId]); } catch { /* best-effort rollback */ }
    }
    if (memberIndexed && userId) {
      try { await redis(['ZREM', 'nixora:members:index:v1', userId]); } catch { /* best-effort rollback */ }
    }
    console.error('Register error', error);
    return res.status(503).json({ error: 'Account storage is not ready. Please try again later.' });
  } finally {
    if (deviceToken && lockToken) {
      await releaseDeviceRegistrationLock(deviceToken, lockToken).catch(() => undefined);
    }
  }
}

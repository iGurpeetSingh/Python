import { randomUUID } from 'node:crypto';
import { addToSet, redis, setJson } from '../lib/store.js';
import { hashPassword, publicUser, setSession, User } from '../lib/auth.js';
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

  const id = randomUUID();
  let usernameReserved = false;
  try {
    const reservation = await redis(['SET', 'username:' + username, JSON.stringify({ id }), 'NX']);
    if (reservation !== 'OK') return res.status(409).json({ error: 'This username is already taken.' });
    usernameReserved = true;

    const pass = hashPassword(password);
    const user: User = { id, username, displayName: displayName || username, passwordHash: pass.salt + ':' + pass.hash, createdAt: Date.now() };
    await setJson('user:' + id, { ...user, lastLoginAt: user.createdAt });
    await recordMemberIndex(id, user.createdAt);
    // Personal AI Agent is provisioned only for the configured owner account.
    if (isNixoraOwner(id)) {
      await addToSet('user:' + id + ':chats', 'agent:' + id);
      await setJson('agent:' + id, { id: 'agent:' + id, kind: 'agent', title: 'My AI Agent', members: [id], createdAt: Date.now(), agentEnabled: true });
    }

    setSession(res, id);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(201).json({ user: publicUser(user) });
  } catch (error) {
    if (usernameReserved) {
      try { await redis(['DEL', 'username:' + username]); } catch { /* best-effort rollback */ }
    }
    console.error('Register error', error);
    return res.status(503).json({ error: 'Account storage is not ready. Please try again later.' });
  }
}

import { randomUUID } from 'node:crypto';
import { addToSet, getJson, setJson } from '../_lib/store.js';
import { hashPassword, publicUser, setSession, User } from '../_lib/auth.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const username = String(req.body?.username || '').trim().toLowerCase();
    const displayName = String(req.body?.displayName || username).trim().slice(0, 32);
    const password = String(req.body?.password || '');
    if (!/^[a-z0-9_]{3,20}$/.test(username)) return res.status(400).json({ error: 'Username must be 3–20 characters: letters, numbers or underscore.' });
    if (password.length < 8 || password.length > 128) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    if (await getJson<User>('username:' + username)) return res.status(409).json({ error: 'This username is already taken.' });
    const id = randomUUID();
    const pass = hashPassword(password);
    const user: User = { id, username, displayName: displayName || username, passwordHash: pass.salt + ':' + pass.hash, createdAt: Date.now() };
    await setJson('user:' + id, user);
    await setJson('username:' + username, { id });
    await addToSet('user:' + id + ':chats', 'agent:' + id);
    await setJson('agent:' + id, { id: 'agent:' + id, kind: 'agent', title: 'My AI Agent', members: [id], createdAt: Date.now(), agentEnabled: true });
    setSession(res, id);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(201).json({ user: publicUser(user) });
  } catch (error) {
    console.error('Register error', error);
    return res.status(503).json({ error: 'Account storage is not ready. Please try again later.' });
  }
}

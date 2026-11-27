import { getJson } from '../_lib/store.js';
import { publicUser, setSession, verifyPassword, User } from '../_lib/auth.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const username = String(req.body?.username || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const index = await getJson<{id:string}>('username:' + username);
    const user = index ? await getJson<User>('user:' + index.id) : null;
    if (!user) return res.status(401).json({ error: 'Username or password is incorrect.' });
    const split = user.passwordHash.indexOf(':');
    if (split < 1 || !verifyPassword(password, user.passwordHash.slice(0, split), user.passwordHash.slice(split + 1))) {
      return res.status(401).json({ error: 'Username or password is incorrect.' });
    }
    setSession(res, user.id);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ user: publicUser(user) });
  } catch (error) {
    console.error('Login error', error);
    return res.status(503).json({ error: 'Account storage is not ready. Please try again later.' });
  }
}

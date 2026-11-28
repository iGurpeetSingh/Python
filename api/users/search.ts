import { currentUser, publicUser, User } from '../../server/lib/auth.js';
import { getJson } from '../../server/lib/store.js';
import { enforceRateLimit } from '../../server/lib/security.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  if (!await enforceRateLimit(req, res, { scope: 'user-search-ip', limit: 30, windowSeconds: 60 })) return;
  try {
    const me = await currentUser(req);
    if (!me) return res.status(401).json({ error: 'Please log in.' });
    const rawQuery = String(req.query?.q || '').trim().toLowerCase().replace(/^@/, '');
    if (rawQuery.length > 20) return res.status(400).json({ error: 'Username search must be 20 characters or fewer.' });
    if (rawQuery.length < 2) return res.status(200).json({ users: [] });
    if (!/^[a-z0-9_]+$/.test(rawQuery)) return res.status(400).json({ error: 'Invalid username search.' });
    const index = await getJson<{ id: string }>('username:' + rawQuery);
    if (!index || index.id === me.id) return res.status(200).json({ users: [] });
    const user = await getJson<User>('user:' + index.id);
    return res.status(200).json({ users: user && (!user.accountStatus || user.accountStatus === 'active') ? [publicUser(user)] : [] });
  } catch {
    return res.status(503).json({ error: 'User search is temporarily unavailable.' });
  }
}

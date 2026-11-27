import { currentUser, publicUser, User } from '../_lib/auth.js';
import { getJson } from '../_lib/store.js';
export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const me = await currentUser(req);
    if (!me) return res.status(401).json({ error: 'Please log in.' });
    const q = String(req.query?.q || '').trim().toLowerCase().replace(/^@/, '').slice(0, 20);
    if (q.length < 2) return res.status(200).json({ users: [] });
    const index = await getJson<{id:string}>('username:' + q);
    if (!index || index.id === me.id) return res.status(200).json({ users: [] });
    const user = await getJson<User>('user:' + index.id);
    return res.status(200).json({ users: user ? [publicUser(user)] : [] });
  } catch {
    return res.status(503).json({ error: 'User search is temporarily unavailable.' });
  }
}

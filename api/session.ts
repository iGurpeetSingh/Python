import { currentUser, publicUser } from '../server/lib/auth.js';
import { enforceRateLimit } from '../server/lib/security.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  if (!await enforceRateLimit(req, res, { scope: 'session-ip', limit: 120, windowSeconds: 60 })) return;
  try {
    const user = await currentUser(req);
    res.setHeader('Cache-Control', 'no-store');
    if (!user) return res.status(401).json({ authenticated: false });
    return res.status(200).json({ authenticated: true, user: publicUser(user) });
  } catch {
    return res.status(503).json({ error: 'Account storage is not configured.' });
  }
}

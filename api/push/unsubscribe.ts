import { currentUser } from '../_lib/auth.js';
import { removePushSubscription } from '../_lib/push.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const user = await currentUser(req);
    if (!user) return res.status(401).json({ error: 'Login required.' });
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const endpoint = String(body.endpoint || '');
    if (!endpoint || endpoint.length > 2048) return res.status(400).json({ error: 'Invalid push endpoint.' });
    await removePushSubscription(user.id, endpoint);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ unsubscribed: true });
  } catch (error) {
    console.error('Nixora push unsubscribe error', error);
    return res.status(503).json({ error: 'Could not remove notification subscription.' });
  }
}

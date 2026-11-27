import { currentUser } from '../_lib/auth.js';
import { savePushSubscription, type PushSubscriptionRecord } from '../_lib/push.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const user = await currentUser(req);
    if (!user) return res.status(401).json({ error: 'Login required.' });
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const endpoint = String(body.endpoint || '');
    const p256dh = String(body.keys?.p256dh || '');
    const auth = String(body.keys?.auth || '');
    let parsedEndpoint: URL;
    try { parsedEndpoint = new URL(endpoint); } catch { return res.status(400).json({ error: 'Invalid push endpoint.' }); }
    if (parsedEndpoint.protocol !== 'https:' || !p256dh || !auth || p256dh.length > 256 || auth.length > 128) {
      return res.status(400).json({ error: 'Invalid push subscription.' });
    }
    await savePushSubscription(user.id, {
      endpoint,
      expirationTime: typeof body.expirationTime === 'number' ? body.expirationTime : null,
      keys: { p256dh, auth },
    } as PushSubscriptionRecord);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ subscribed: true });
  } catch (error) {
    console.error('Nixora push subscribe error', error);
    return res.status(503).json({ error: 'Could not save notification subscription.' });
  }
}

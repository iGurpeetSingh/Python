import { currentUser, publicUser } from './_lib/auth.js';
import { setJson } from './_lib/store.js';
import { removePushSubscription, savePushSubscription, type PushSubscriptionRecord } from './_lib/push.js';

const MAX_AVATAR_LENGTH = 180_000;

export default async function handler(req: any, res: any) {
  try {
    const user = await currentUser(req);
    if (!user) return res.status(401).json({ error: 'Please log in.' });

    if (req.method === 'GET') {
      if (req.query?.pushKey === '1') {
        const publicKey = process.env.VAPID_PUBLIC_KEY || '';
        if (!publicKey) return res.status(503).json({ error: 'Push notifications are not configured on the server yet.' });
        res.setHeader('Cache-Control', 'public, max-age=300');
        return res.status(200).json({ publicKey });
      }
      return res.status(200).json({ user: publicUser(user) });
    }
    if (req.method === 'POST') {
      const action = String(req.body?.pushAction || '');
      if (action === 'subscribe') {
        const subscription = req.body?.subscription || {};
        const endpoint = String(subscription.endpoint || '');
        const p256dh = String(subscription.keys?.p256dh || '');
        const auth = String(subscription.keys?.auth || '');
        let parsedEndpoint: URL;
        try { parsedEndpoint = new URL(endpoint); } catch { return res.status(400).json({ error: 'Invalid push endpoint.' }); }
        if (parsedEndpoint.protocol !== 'https:' || !p256dh || !auth || p256dh.length > 256 || auth.length > 128) {
          return res.status(400).json({ error: 'Invalid push subscription.' });
        }
        await savePushSubscription(user.id, {
          endpoint,
          expirationTime: typeof subscription.expirationTime === 'number' ? subscription.expirationTime : null,
          keys: { p256dh, auth },
        } as PushSubscriptionRecord);
        res.setHeader('Cache-Control', 'no-store, private');
        return res.status(200).json({ subscribed: true });
      }
      if (action === 'unsubscribe') {
        const endpoint = String(req.body?.endpoint || '');
        if (!endpoint || endpoint.length > 2048) return res.status(400).json({ error: 'Invalid push endpoint.' });
        await removePushSubscription(user.id, endpoint);
        res.setHeader('Cache-Control', 'no-store, private');
        return res.status(200).json({ unsubscribed: true });
      }
      return res.status(400).json({ error: 'Invalid profile action.' });
    }
    if (req.method !== 'PATCH') {
      res.setHeader('Allow', 'GET, PATCH, POST');
      return res.status(405).json({ error: 'Method not allowed' });
    }

    const avatarUrl = String(req.body?.avatarUrl || '');
    if (avatarUrl && (
      avatarUrl.length > MAX_AVATAR_LENGTH ||
      !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(avatarUrl)
    )) {
      return res.status(400).json({ error: 'Profile image must be a JPEG, PNG or WebP under 130 KB after resizing.' });
    }

    const updated = { ...user, avatarUrl: avatarUrl || '' };
    await setJson('user:' + user.id, updated);
    res.setHeader('Cache-Control', 'no-store, private');
    return res.status(200).json({ user: publicUser(updated) });
  } catch (error) {
    console.error('Profile update error', error);
    return res.status(503).json({ error: 'Profile could not be saved. Please try again.' });
  }
}

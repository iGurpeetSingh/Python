import { currentUser, publicUser } from '../server/lib/auth.js';
import { compareAndSetJson, getJson, redis, setJson } from '../server/lib/store.js';
import { removePushSubscription, savePushSubscription, updatePushSubscriptionPreferences, type PushSubscriptionRecord } from '../server/lib/push.js';
import { isNixoraOwner } from '../server/lib/owner.js';
import { checkBodySize, enforceRateLimit, isPlainObject } from '../server/lib/security.js';

const MAX_AVATAR_LENGTH = 180_000;
const MAX_PERSONAL_RULES_BYTES = 12_000;

export default async function handler(req: any, res: any) {
  if (!await enforceRateLimit(req, res, { scope: 'profile-ip', limit: 60, windowSeconds: 60 })) return;
  const maxBodyBytes = req.method === 'PATCH' ? 200_000 : req.method === 'PUT' ? 16_384 : req.method === 'POST' ? 8192 : 1024;
  if (!checkBodySize(req, res, maxBodyBytes)) return;

  try {
    const user = await currentUser(req);
    if (!user) return res.status(401).json({ error: 'Please log in.' });

    if (req.method === 'GET') {
      if (String(req.query?.section || '') === 'personal-ai-rules') {
        if (!isNixoraOwner(user.id)) return res.status(403).json({ error: 'Personal AI settings are available only to the owner.' });
        const saved = await getJson<{ instructions?: string }>('user:' + user.id + ':personal-ai-rules');
        res.setHeader('Cache-Control', 'no-store, private');
        return res.status(200).json({ instructions: saved?.instructions || '' });
      }
      if (req.query?.pushKey === '1') {
        const publicKey = process.env.VAPID_PUBLIC_KEY || '';
        if (!publicKey) return res.status(503).json({ error: 'Push notifications are not configured on the server yet.' });
        res.setHeader('Cache-Control', 'public, max-age=300');
        return res.status(200).json({ publicKey });
      }
      res.setHeader('Cache-Control', 'no-store, private');
      return res.status(200).json({ user: publicUser(user) });
    }

    if (req.method === 'POST') {
      if (!isPlainObject(req.body)) return res.status(400).json({ error: 'Invalid profile action.' });
      const action = String(req.body.pushAction || '');
      if (action === 'subscribe') {
        const subscription = req.body.subscription || {};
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
          preferences: { vibration: subscription.preferences?.vibration !== false },
        } as PushSubscriptionRecord);
        res.setHeader('Cache-Control', 'no-store, private');
        return res.status(200).json({ subscribed: true });
      }
      if (action === 'preferences') {
        const endpoint = String(req.body.endpoint || '');
        const vibration = req.body.preferences?.vibration;
        if (!endpoint || endpoint.length > 2048 || typeof vibration !== 'boolean') {
          return res.status(400).json({ error: 'Invalid notification preferences.' });
        }
        const updated = await updatePushSubscriptionPreferences(user.id, endpoint, { vibration });
        if (!updated) return res.status(404).json({ error: 'Push subscription was not found on this device.' });
        res.setHeader('Cache-Control', 'no-store, private');
        return res.status(200).json({ saved: true });
      }
      if (action === 'unsubscribe') {
        const endpoint = String(req.body.endpoint || '');
        if (!endpoint || endpoint.length > 2048) return res.status(400).json({ error: 'Invalid push endpoint.' });
        await removePushSubscription(user.id, endpoint);
        res.setHeader('Cache-Control', 'no-store, private');
        return res.status(200).json({ unsubscribed: true });
      }
      return res.status(400).json({ error: 'Invalid profile action.' });
    }

    if (req.method === 'PUT') {
      if (!isPlainObject(req.body) || req.body.section !== 'personal-ai-rules') {
        return res.status(400).json({ error: 'Invalid Personal AI settings request.' });
      }
      if (!isNixoraOwner(user.id)) return res.status(403).json({ error: 'Personal AI settings are available only to the owner.' });
      if (typeof req.body.instructions !== 'string') return res.status(400).json({ error: 'Instructions must be plain text.' });
      const instructions = req.body.instructions.trim();
      if (Buffer.byteLength(instructions, 'utf8') > MAX_PERSONAL_RULES_BYTES || instructions.includes('\0')) {
        return res.status(400).json({ error: 'Personal Rules must be plain text and no larger than 12 KB.' });
      }
      if (instructions) {
        await setJson('user:' + user.id + ':personal-ai-rules', { instructions, updatedAt: Date.now() });
      } else {
        await redis(['DEL', 'user:' + user.id + ':personal-ai-rules']);
      }
      res.setHeader('Cache-Control', 'no-store, private');
      return res.status(200).json({ saved: true, instructions });
    }

    if (req.method !== 'PATCH') {
      res.setHeader('Allow', 'GET, PUT, PATCH, POST');
      return res.status(405).json({ error: 'Method not allowed' });
    }
    if (!isPlainObject(req.body)) return res.status(400).json({ error: 'Invalid profile update.' });

    const hasAvatarUpdate = Object.prototype.hasOwnProperty.call(req.body, 'avatarUrl');
    const hasNameUpdate = Object.prototype.hasOwnProperty.call(req.body, 'displayName');
    if (!hasAvatarUpdate && !hasNameUpdate) {
      return res.status(400).json({ error: 'Choose a profile name or image to update.' });
    }

    let avatarUrl = user.avatarUrl || '';
    if (hasAvatarUpdate) {
      avatarUrl = typeof req.body.avatarUrl === 'string' ? req.body.avatarUrl : '';
      if (avatarUrl && (
        avatarUrl.length > MAX_AVATAR_LENGTH ||
        !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(avatarUrl)
      )) {
        return res.status(400).json({ error: 'Profile image must be a JPEG, PNG or WebP under 130 KB after resizing.' });
      }
    }

    let displayName = user.displayName || user.username;
    if (hasNameUpdate) {
      if (typeof req.body.displayName !== 'string') {
        return res.status(400).json({ error: 'Display name must be plain text.' });
      }
      displayName = req.body.displayName.trim();
      if (!displayName || displayName.length > 32 || displayName.includes('\\0')) {
        return res.status(400).json({ error: 'Display name must be 1–32 characters.' });
      }
    }

    const updated = {
      ...user,
      ...(hasAvatarUpdate ? { avatarUrl } : {}),
      ...(hasNameUpdate ? { displayName } : {}),
    };
    const saved = await compareAndSetJson('user:' + user.id, user, updated);
    if (!saved) return res.status(409).json({ error: 'Account changed while the profile was being updated. Reload and try again.' });
    res.setHeader('Cache-Control', 'no-store, private');
    return res.status(200).json({ user: publicUser(updated) });
  } catch (error) {
    console.error('Profile update error', error);
    return res.status(503).json({ error: 'Profile could not be saved. Please try again.' });
  }
}

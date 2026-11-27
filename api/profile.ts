import { currentUser, publicUser } from './_lib/auth.js';
import { setJson } from './_lib/store.js';

const MAX_AVATAR_LENGTH = 180_000;

export default async function handler(req: any, res: any) {
  try {
    const user = await currentUser(req);
    if (!user) return res.status(401).json({ error: 'Please log in.' });

    if (req.method === 'GET') {
      return res.status(200).json({ user: publicUser(user) });
    }
    if (req.method !== 'PATCH') {
      res.setHeader('Allow', 'GET, PATCH');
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

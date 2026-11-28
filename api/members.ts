import { currentUser, User } from '../server/lib/auth.js';
import { getJson } from '../server/lib/store.js';
import { getMemberDirectory } from '../server/lib/members.js';
import { ensurePrivateChat } from '../server/lib/private-chat.js';
import { isNixoraOwner } from '../server/lib/owner.js';
import { checkBodySize, enforceRateLimit, isPlainObject } from '../server/lib/security.js';

export default async function handler(req: any, res: any) {
  if (!await enforceRateLimit(req, res, { scope: 'members-directory-ip', limit: 60, windowSeconds: 60 })) return;
  try {
    const owner = await currentUser(req);
    if (!owner) return res.status(401).json({ error: 'Please log in.' });
    if (!isNixoraOwner(owner.id)) return res.status(403).json({ error: 'Members directory is only available to the Nixora owner.' });

    if (req.method === 'GET') {
      if (!await enforceRateLimit(req, res, { scope: 'members-directory-owner', identity: owner.id, keyMode: 'identity', limit: 90, windowSeconds: 60 })) return;
      const rawStatus = String(req.query?.status || 'all');
      const status = rawStatus === 'added' || rawStatus === 'not-added' ? rawStatus : 'all';
      const result = await getMemberDirectory(owner.id, {
        search: String(req.query?.q || '').slice(0, 80),
        status,
        page: Number(req.query?.page || 1),
        pageSize: Number(req.query?.pageSize || 30),
      });
      res.setHeader('Cache-Control', 'no-store, private');
      return res.status(200).json(result);
    }

    if (req.method === 'POST') {
      if (!checkBodySize(req, res, 2048) || !isPlainObject(req.body)) {
        if (!res.headersSent) res.status(400).json({ error: 'Invalid friend request.' });
        return;
      }
      const username = String(req.body.username || '').trim().toLowerCase().replace(/^@/, '');
      if (!/^[a-z0-9_]{3,20}$/.test(username)) return res.status(400).json({ error: 'Enter a valid member username.' });
      const index = await getJson<{ id: string }>('username:' + username);
      const other = index ? await getJson<User>('user:' + index.id) : null;
      if (!other) return res.status(404).json({ error: 'Registered member not found.' });
      const result = await ensurePrivateChat(owner, other);
      res.setHeader('Cache-Control', 'no-store, private');
      return res.status(200).json({
        added: true,
        created: result.created,
        chat: { id: result.id, username: other.username, displayName: other.displayName },
      });
    }

    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  } catch (error) {
    console.error('Members directory error', error);
    return res.status(503).json({ error: 'Members directory is temporarily unavailable.' });
  }
}

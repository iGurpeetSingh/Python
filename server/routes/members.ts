import { currentUser, User } from '../lib/auth.js';
import { getJson } from '../lib/store.js';
import { getMemberDirectory } from '../lib/members.js';
import { ensurePrivateChat } from '../lib/private-chat.js';
import { moderateAccountForOwner, type AccountModerationStatus } from '../lib/account-security.js';
import { isNixoraOwner } from '../lib/owner.js';
import { checkBodySize, enforceRateLimit, isPlainObject } from '../lib/security.js';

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
      const rawAccountStatus = String(req.query?.accountStatus || 'all');
      const accountStatus = ['active', 'restricted', 'suspended', 'removed'].includes(rawAccountStatus)
        ? rawAccountStatus as AccountModerationStatus
        : 'all';
      const result = await getMemberDirectory(owner.id, {
        search: String(req.query?.q || '').slice(0, 80),
        status,
        accountStatus,
        page: Number(req.query?.page || 1),
        pageSize: Number(req.query?.pageSize || 30),
      });
      res.setHeader('Cache-Control', 'no-store, private');
      return res.status(200).json(result);
    }

    if (req.method === 'PATCH') {
      if (!checkBodySize(req, res, 4096) || !isPlainObject(req.body)) {
        if (!res.headersSent) res.status(400).json({ error: 'Invalid member moderation request.' });
        return;
      }
      if (!await enforceRateLimit(req, res, { scope: 'members-moderation-owner', identity: owner.id, keyMode: 'identity', limit: 50, windowSeconds: 900 })) return;
      const userId = String(req.body.userId || '').trim();
      const nextStatus = String(req.body.accountStatus || '') as AccountModerationStatus;
      const reason = String(req.body.reason || '').trim();
      if (!/^[a-f0-9-]{36}$/i.test(userId)) return res.status(400).json({ error: 'Invalid member ID.' });
      if (!['active', 'restricted', 'suspended', 'removed'].includes(nextStatus)) {
        return res.status(400).json({ error: 'Choose a valid member access state.' });
      }
      if (nextStatus !== 'active' && (reason.length < 3 || reason.length > 200)) {
        return res.status(400).json({ error: 'Action reason must be between 3 and 200 characters.' });
      }
      const updated = await moderateAccountForOwner(owner.id, userId, nextStatus, reason);
      res.setHeader('Cache-Control', 'no-store, private');
      return res.status(200).json({ ok: true, member: updated });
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
      if (!other || other.accountStatus === 'removed') return res.status(404).json({ error: 'Registered member not found.' });
      if (other.accountStatus === 'restricted' || other.accountStatus === 'suspended') {
        return res.status(403).json({ error: 'This member is not currently accepting new private chats.' });
      }
      const result = await ensurePrivateChat(owner, other);
      res.setHeader('Cache-Control', 'no-store, private');
      return res.status(200).json({
        added: true,
        created: result.created,
        chat: { id: result.id, username: other.username, displayName: other.displayName },
      });
    }

    res.setHeader('Allow', 'GET, POST, PATCH');
    return res.status(405).json({ error: 'Method not allowed.' });
  } catch (error) {
    console.error('Members directory error', error);
    return res.status(503).json({ error: 'Members directory is temporarily unavailable.' });
  }
}

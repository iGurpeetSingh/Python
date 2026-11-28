import { createHash } from 'node:crypto';
import { currentUser, User } from '../lib/auth.js';
import { addToSet, getJson, getSet, redis, setJson } from '../lib/store.js';
import { getNixoraOwnerId, isNixoraOwner } from '../lib/owner.js';
import { checkBodySize, enforceRateLimit, isPlainObject } from '../lib/security.js';

export default async function handler(req: any, res: any) {
  if (!await enforceRateLimit(req, res, { scope: 'chats-ip', limit: 120, windowSeconds: 60 })) return;
  if (req.method === 'POST' && (!checkBodySize(req, res, 4096) || !isPlainObject(req.body))) {
    if (!res.headersSent) res.status(400).json({ error: 'Invalid chat request.' });
    return;
  }
  try {
    const me = await currentUser(req);
    if (!me) return res.status(401).json({ error: 'Please log in.' });

    if (req.method === 'GET') {
      const chatSetKey = 'user:' + me.id + ':chats';
      const storedIds = await getSet(chatSetKey);
      const ownerId = getNixoraOwnerId();
      const owner = isNixoraOwner(me.id);
      const ownerAgentId = ownerId ? 'agent:' + ownerId : '';
      // Remove stale/non-owner Personal Agent links without deleting any user's account or chat history.
      for (const staleAgentId of storedIds.filter((id) => id.startsWith('agent:') && (!owner || id !== ownerAgentId))) {
        await redis(['SREM', chatSetKey, staleAgentId]);
      }
      let ids = storedIds.filter((id) => !id.startsWith('agent:') || (owner && id === ownerAgentId));
      if (owner && ownerAgentId) {
        await addToSet(chatSetKey, ownerAgentId);
        if (!ids.includes(ownerAgentId)) ids = [...ids, ownerAgentId];
        // Preserve existing owner history; create only the lightweight metadata record if it is missing.
        const existingAgent = await getJson<any>(ownerAgentId);
        if (!existingAgent) {
          await setJson(ownerAgentId, { id: ownerAgentId, kind: 'agent', title: 'My AI Agent', members: [ownerId], createdAt: Date.now(), agentEnabled: true });
        }
      }
      const chats: any[] = [];
      for (const id of ids) {
        if (owner && id === ownerAgentId) {
          chats.push({ id, kind: 'agent', title: 'My AI Agent', username: 'nixora-ai', agentEnabled: true, lastMessage: '' });
          continue;
        }
        if (!/^[a-f0-9]{32}$/.test(id)) continue;
        const convo = await getJson<any>('chat:' + id);
        if (!convo || !Array.isArray(convo.members) || !convo.members.includes(me.id)) continue;
        const otherId = convo.members.find((member: string) => member !== me.id);
        const other = otherId ? await getJson<User>('user:' + otherId) : null;
        if (other) chats.push({
          id, kind: 'dm', title: other.displayName, username: other.username, userId: other.id, avatarUrl: other.avatarUrl || '',
          agentEnabled: owner && (typeof convo.agentEnabledByUser?.[me.id] === 'boolean'
            ? convo.agentEnabledByUser[me.id]
            : convo.agentEnabled !== false),
          lastMessage: convo.lastMessage || '',
        });
      }
      chats.sort((a, b) => a.kind === 'agent' ? -1 : b.kind === 'agent' ? 1 : 0);
      return res.status(200).json({ chats });
    }

    if (req.method === 'POST') {
      if (me.accountStatus === 'restricted') return res.status(403).json({ error: 'इस account पर read-only restriction है। नई private chat शुरू नहीं की जा सकती।' });
      const username = String(req.body?.username || '').trim().toLowerCase().replace(/^@/, '');
      if (username.length > 20 || !/^[a-z0-9_]{3,20}$/.test(username)) return res.status(400).json({ error: 'Enter a valid username.' });
      const index = await getJson<{ id: string }>('username:' + username);
      if (!index || index.id === me.id) return res.status(404).json({ error: 'User not found.' });
      const other = await getJson<User>('user:' + index.id);
      if (!other || other.accountStatus === 'removed') return res.status(404).json({ error: 'User not found.' });
      if (other.accountStatus === 'restricted' || other.accountStatus === 'suspended') {
        return res.status(403).json({ error: 'यह member फिलहाल नई private chats स्वीकार नहीं कर सकता।' });
      }

      const id = createHash('sha256').update([me.id, other.id].sort().join(':')).digest('hex').slice(0, 32);
      const record = await getJson<any>('chat:' + id) || {
        id, kind: 'dm', members: [me.id, other.id], createdAt: Date.now(), agentEnabled: true,
        agentEnabledByUser: { [me.id]: true, [other.id]: true }, lastMessage: '',
      };
      if (!Array.isArray(record.members) || !record.members.includes(me.id) || !record.members.includes(other.id)) {
        return res.status(409).json({ error: 'Chat membership validation failed.' });
      }

      await setJson('chat:' + id, record);
      await addToSet('user:' + me.id + ':chats', id);
      await addToSet('user:' + other.id + ':chats', id);
      return res.status(200).json({
        chat: {
          id, kind: 'dm', title: other.displayName, username: other.username, userId: other.id, avatarUrl: other.avatarUrl || '',
          agentEnabled: typeof record.agentEnabledByUser?.[me.id] === 'boolean'
            ? record.agentEnabledByUser[me.id]
            : record.agentEnabled !== false,
        },
      });
    }

    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (error) {
    console.error('Chats API error', error);
    return res.status(503).json({ error: 'Chat storage is temporarily unavailable.' });
  }
}

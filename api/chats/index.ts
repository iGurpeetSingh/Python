import { createHash } from 'node:crypto';
import { currentUser, User } from '../_lib/auth.js';
import { addToSet, getJson, getSet, setJson } from '../_lib/store.js';

export default async function handler(req: any, res: any) {
  try {
    const me = await currentUser(req);
    if (!me) return res.status(401).json({ error: 'Please log in.' });

    if (req.method === 'GET') {
      const ids = await getSet('user:' + me.id + ':chats');
      const chats: any[] = [];
      for (const id of ids) {
        if (id === 'agent:' + me.id) {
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
          agentEnabled: convo.agentEnabled !== false, lastMessage: convo.lastMessage || '',
        });
      }
      chats.sort((a, b) => a.kind === 'agent' ? -1 : b.kind === 'agent' ? 1 : 0);
      return res.status(200).json({ chats });
    }

    if (req.method === 'POST') {
      const username = String(req.body?.username || '').trim().toLowerCase().replace(/^@/, '');
      if (!/^[a-z0-9_]{3,20}$/.test(username)) return res.status(400).json({ error: 'Enter a valid username.' });
      const index = await getJson<{ id: string }>('username:' + username);
      if (!index || index.id === me.id) return res.status(404).json({ error: 'User not found.' });
      const other = await getJson<User>('user:' + index.id);
      if (!other) return res.status(404).json({ error: 'User not found.' });

      const id = createHash('sha256').update([me.id, other.id].sort().join(':')).digest('hex').slice(0, 32);
      const record = await getJson<any>('chat:' + id) || {
        id, kind: 'dm', members: [me.id, other.id], createdAt: Date.now(), agentEnabled: true, lastMessage: '',
      };
      if (!Array.isArray(record.members) || !record.members.includes(me.id) || !record.members.includes(other.id)) {
        return res.status(409).json({ error: 'Chat membership validation failed.' });
      }

      await setJson('chat:' + id, record);
      await addToSet('user:' + me.id + ':chats', id);
      await addToSet('user:' + other.id + ':chats', id);
      return res.status(200).json({
        chat: { id, kind: 'dm', title: other.displayName, username: other.username, userId: other.id, avatarUrl: other.avatarUrl || '', agentEnabled: record.agentEnabled !== false },
      });
    }

    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (error) {
    console.error('Chats API error', error);
    return res.status(503).json({ error: 'Chat storage is temporarily unavailable.' });
  }
}

import { currentUser } from '../lib/auth.js';
import { getJson, setJson } from '../lib/store.js';
import { checkBodySize, enforceRateLimit, isPlainObject } from '../lib/security.js';
import { isNixoraOwner } from '../lib/owner.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'PATCH') {
    res.setHeader('Allow', 'PATCH');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!checkBodySize(req, res, 2048) || !isPlainObject(req.body)) {
    if (!res.headersSent) res.status(400).json({ error: 'Invalid chat AI settings.' });
    return;
  }
  if (!await enforceRateLimit(req, res, { scope: 'chat-agent-ip', limit: 30, windowSeconds: 60 })) return;
  try {
    const user = await currentUser(req);
    if (!user) return res.status(401).json({ error: 'Please log in.' });
    if (user.accountStatus === 'restricted') return res.status(403).json({ error: 'इस account पर read-only restriction है। Chat AI settings नहीं बदली जा सकतीं।' });
    if (!isNixoraOwner(user.id)) return res.status(403).json({ error: 'Guri AI Agent settings केवल Owner बदल सकता है।' });
    const chatId = String(req.body?.chatId || '');
    const enabled = req.body?.enabled;
    if (!/^[a-f0-9]{32}$/.test(chatId) || typeof enabled !== 'boolean') {
      return res.status(400).json({ error: 'Invalid chat AI settings.' });
    }
    const chat = await getJson<any>('chat:' + chatId);
    if (!chat || !Array.isArray(chat.members) || !chat.members.includes(user.id)) {
      return res.status(404).json({ error: 'Chat not found.' });
    }
    const settings = chat.agentEnabledByUser && typeof chat.agentEnabledByUser === 'object' && !Array.isArray(chat.agentEnabledByUser)
      ? { ...chat.agentEnabledByUser }
      : {};
    const legacyValue = chat.agentEnabled !== false;
    for (const memberId of chat.members) {
      if (typeof settings[memberId] !== 'boolean') settings[memberId] = legacyValue;
    }
    settings[user.id] = enabled;
    chat.agentEnabledByUser = settings;
    chat.updatedAt = Date.now();
    await setJson('chat:' + chatId, chat);
    return res.status(200).json({ chatId, enabled });
  } catch (error) {
    console.error('Chat AI settings error', error);
    return res.status(503).json({ error: 'Could not update AI settings.' });
  }
}

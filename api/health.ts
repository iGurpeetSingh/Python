import { currentUser } from '../server/lib/auth.js';
import { getJson, getSet, redis } from '../server/lib/store.js';
import { checkBodySize, isPlainObject, safeSecretMatch } from '../server/lib/security.js';

async function diagnostics() {
  const ablyConfigured = Boolean(process.env.ABLY_API_KEY);
  const groqConfigured = Boolean(process.env.GROQ_API_KEY);
  const accountStorageConfigured = Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
  let accountStorageConnected = false;
  if (accountStorageConfigured) {
    try { accountStorageConnected = (await redis(['PING'])) === 'PONG'; }
    catch (error) { console.error('Redis health check failed:', error); }
  }
  return {
    ok: ablyConfigured && groqConfigured && accountStorageConnected,
    ablyConfigured,
    groqConfigured,
    accountStorageConfigured,
    accountStorageConnected,
    features: ['accounts', 'user-search', 'private-messages', 'personal-ai', 'offline-chat-ai', 'personal-ai-rules'],
  };
}

async function findAuditTestAccounts(): Promise<Array<{ key: string; username: string; id: string }>> {
  const patterns = ['username:sectest*', 'username:idortest*'];
  const found: Array<{ key: string; username: string; id: string }> = [];
  for (const pattern of patterns) {
    let cursor = '0';
    let pages = 0;
    do {
      const page = await redis(['SCAN', cursor, 'MATCH', pattern, 'COUNT', 100]);
      if (!Array.isArray(page) || page.length !== 2 || !Array.isArray(page[1])) {
        throw new Error('Redis SCAN returned an invalid result.');
      }
      cursor = String(page[0]);
      for (const key of page[1].map(String)) {
        const raw = await redis(['GET', key]);
        if (typeof raw !== 'string') continue;
        try {
          const index = JSON.parse(raw);
          const username = key.slice('username:'.length);
          if (index?.id && (username.startsWith('sectest') || username.startsWith('idortest'))) {
            found.push({ key, username, id: String(index.id) });
          }
        } catch { /* ignore malformed username index entries */ }
      }
      pages++;
      if (pages > 100) throw new Error('Audit account scan exceeded its safety page limit.');
    } while (cursor !== '0');
  }
  return found;
}

async function deleteAuditTestAccounts(): Promise<number> {
  const accounts = await findAuditTestAccounts();
  let deleted = 0;
  for (const account of accounts) {
    const chatIds = await getSet('user:' + account.id + ':chats');
    for (const chatId of chatIds) {
      if (!/^[a-f0-9]{32}$/.test(chatId)) continue;
      const chat = await getJson<any>('chat:' + chatId);
      if (Array.isArray(chat?.members)) {
        for (const otherId of chat.members.filter((member: string) => member !== account.id)) {
          await redis(['SREM', 'user:' + otherId + ':chats', chatId]);
        }
      }
      // Remove only metadata links for test-account conversations. Ably message history is not purged.
      await redis(['DEL', 'chat:' + chatId]);
    }
    await redis([
      'DEL',
      account.key,
      'user:' + account.id,
      'user:' + account.id + ':chats',
      'user:' + account.id + ':push-subscriptions',
      'user:' + account.id + ':personal-ai-rules',
      'agent:' + account.id,
    ]);
    deleted++;
  }
  return deleted;
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  const healthSecret = process.env.HEALTH_SECRET || '';
  const providedSecret = req.headers?.['x-health-secret'];
  const secretAuthorized = safeSecretMatch(providedSecret, healthSecret);

  if (req.method === 'GET') {
    if (!secretAuthorized) {
      try {
        if (!await currentUser(req)) return res.status(200).json({ ok: true });
      } catch {
        return res.status(200).json({ ok: true });
      }
    }
    return res.status(200).json(await diagnostics());
  }

  if (req.method === 'POST') {
    if (!secretAuthorized) return res.status(401).json({ error: 'Unauthorized' });
    if (!checkBodySize(req, res, 2048) || !isPlainObject(req.body)) {
      if (!res.headersSent) return res.status(400).json({ error: 'Invalid maintenance request.' });
      return;
    }
    if (req.body.action !== 'cleanup-audit-test-accounts') {
      return res.status(400).json({ error: 'Unknown maintenance action.' });
    }
    try {
      const deletedAccounts = await deleteAuditTestAccounts();
      return res.status(200).json({ ok: true, deletedAccounts });
    } catch (error) {
      console.error('Audit test-account cleanup failed:', error);
      return res.status(503).json({ error: 'Audit account cleanup could not be completed safely.' });
    }
  }

  res.setHeader('Allow', 'GET, POST');
  return res.status(405).json({ error: 'Method not allowed' });
}

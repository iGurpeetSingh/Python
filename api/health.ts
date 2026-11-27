import { redis } from './_lib/store.js';

export default async function handler(_req: any, res: any) {
  const ablyConfigured = Boolean(process.env.ABLY_API_KEY);
  const groqConfigured = Boolean(process.env.GROQ_API_KEY);
  const accountStorageConfigured = Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
  let accountStorageConnected = false;

  if (accountStorageConfigured) {
    try {
      accountStorageConnected = (await redis(['PING'])) === 'PONG';
    } catch (error) {
      console.error('Redis health check failed:', error);
    }
  }

  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({
    ok: ablyConfigured && groqConfigured && accountStorageConnected,
    ablyConfigured,
    groqConfigured,
    accountStorageConfigured,
    accountStorageConnected,
    features: ['accounts', 'user-search', 'private-messages', 'personal-ai', 'offline-chat-ai'],
  });
}

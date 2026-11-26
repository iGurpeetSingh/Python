export default function handler(_req: any, res: any) {
  return res.status(200).json({
    ok: true,
    ablyConfigured: Boolean(process.env.ABLY_API_KEY),
    groqConfigured: Boolean(process.env.GROQ_API_KEY),
    accountStorageConfigured: Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN),
    features: ['accounts', 'user-search', 'private-messages', 'personal-ai', 'chat-ai'],
  });
}

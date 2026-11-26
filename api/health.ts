export default function handler(req: any, res: any) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  return res.status(200).json({
    ok: true,
    ablyConfigured: Boolean(process.env.ABLY_API_KEY),
    groqConfigured: Boolean(process.env.GROQ_API_KEY),
    room: 'nixora:general',
    aiWebhook: 'requires Ably dashboard integration setup',
  });
}

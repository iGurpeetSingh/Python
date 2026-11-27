export default function handler(req: any, res: any) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const publicKey = process.env.VAPID_PUBLIC_KEY || '';
  if (!publicKey) return res.status(503).json({ error: 'Push notifications are not configured on the server yet.' });
  res.setHeader('Cache-Control', 'public, max-age=300');
  return res.status(200).json({ publicKey });
}

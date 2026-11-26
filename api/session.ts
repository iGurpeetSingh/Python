import { getOrCreateSession } from './_lib/session.js';

export default function handler(req: any, res: any) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json(getOrCreateSession(req, res));
  } catch {
    return res.status(500).json({ error: 'Session service is not configured.' });
  }
}

import { currentUser, publicUser } from './_lib/auth.js';
export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const user = await currentUser(req);
    res.setHeader('Cache-Control', 'no-store');
    if (!user) return res.status(401).json({ authenticated: false });
    return res.status(200).json({ authenticated: true, user: publicUser(user) });
  } catch {
    return res.status(503).json({ error: 'Account storage is not configured.' });
  }
}

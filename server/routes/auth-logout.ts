import { clearSession } from '../lib/auth.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // Logging out must not depend on Redis, Upstash or rate-limit availability.
  // This endpoint only expires the caller's signed HttpOnly session cookie.
  res.setHeader('Cache-Control', 'no-store, no-cache, max-age=0, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  clearSession(res);

  return res.status(200).json({ ok: true });
}

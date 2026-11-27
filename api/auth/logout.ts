import { clearSession } from '../_lib/auth.js';
import { checkBodySize, enforceRateLimit } from '../_lib/security.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!checkBodySize(req, res, 1024)) return;
  if (!await enforceRateLimit(req, res, { scope: 'logout-ip', limit: 30, windowSeconds: 60 })) return;
  clearSession(res);
  return res.status(200).json({ ok: true });
}

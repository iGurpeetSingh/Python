import { currentUser } from '../../server/lib/auth.js';
import { handleAgentCodeFix } from '../../server/lib/agent-code-fix.js';

export const config = { maxDuration: 60 };

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  let user: any;
  try {
    user = await currentUser(req);
  } catch (error) {
    console.error('Agent New Code Fix authentication failed', error);
    return res.status(503).json({ error: 'Account authentication is temporarily unavailable.' });
  }
  if (!user) return res.status(401).json({ error: 'Please log in again.' });
  return handleAgentCodeFix(user, req, res);
}

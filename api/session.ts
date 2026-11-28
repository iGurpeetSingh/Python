import { bindDeviceToAccount, clearSession, currentUser, getDeviceAccountId, getOrCreateDeviceToken, publicUser, type User } from '../server/lib/auth.js';
import { getJson } from '../server/lib/store.js';
import { enforceRateLimit } from '../server/lib/security.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  if (!await enforceRateLimit(req, res, { scope: 'session-ip', limit: 120, windowSeconds: 60 })) return;
  try {
    const deviceToken = getOrCreateDeviceToken(req, res);
    let user = await currentUser(req, { allowPasswordChangeRequired: true });
    let boundAccountId = await getDeviceAccountId(deviceToken);

    // Existing signed-in sessions are linked the first time this version sees
    // their browser, preserving the account they were already using.
    if (user && !boundAccountId) {
      await bindDeviceToAccount(deviceToken, user.id);
      boundAccountId = await getDeviceAccountId(deviceToken);
    }

    // Do not let an old parallel session silently switch the browser to a
    // different account after it has been permanently linked.
    if (user && boundAccountId && boundAccountId !== user.id) {
      clearSession(res);
      user = null;
    }

    const boundUser = boundAccountId ? await getJson<User>('user:' + boundAccountId) : null;
    res.setHeader('Cache-Control', 'no-store, private');
    return res.status(200).json({
      authenticated: Boolean(user),
      ...(user ? { user: publicUser(user) } : {}),
      registrationAllowed: !boundAccountId,
      boundUsername: boundUser?.username || null,
    });
  } catch (error) {
    console.error('Session check failed:', error);
    return res.status(503).json({ error: 'Account storage is not configured.' });
  }
}

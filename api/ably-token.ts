import { createHmac } from 'node:crypto';
import { currentUser } from '../server/lib/auth.js';
import { getSet } from '../server/lib/store.js';
import { isNixoraOwner } from '../server/lib/owner.js';
import { enforceRateLimit } from '../server/lib/security.js';

function b64(value: unknown) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function signToken(clientId: string, capability: Record<string, string[]>) {
  const key = process.env.ABLY_API_KEY || '';
  const split = key.indexOf(':');
  if (split < 1 || split === key.length - 1) throw new Error('ABLY_API_KEY is missing or invalid.');
  const now = Math.floor(Date.now() / 1000);
  const header = b64({ alg: 'HS256', typ: 'JWT', kid: key.slice(0, split) });
  const payload = b64({
    iat: now,
    // Keep realtime grants short-lived so password-reset session invalidation takes effect quickly.
    exp: now + 300,
    'x-ably-capability': JSON.stringify(capability),
    'x-ably-clientId': clientId,
  });
  const input = header + '.' + payload;
  return input + '.' + createHmac('sha256', key.slice(split + 1)).update(input).digest('base64url');
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') return res.status(405).send('Method not allowed');
  if (!await enforceRateLimit(req, res, { scope: 'ably-token-ip', limit: 60, windowSeconds: 60 })) return;
  try {
    const user = await currentUser(req);
    if (!user) return res.status(401).send('Login required.');
    const ids = await getSet('user:' + user.id + ':chats');
    const readOnly = user.accountStatus === 'restricted';
    const readPermissions = ['subscribe', 'presence', 'history', 'annotation-subscribe'];
    const writePermissions = ['publish', 'subscribe', 'presence', 'history', 'annotation-publish', 'annotation-subscribe'];
    const capability: Record<string, string[]> = {};
    if (isNixoraOwner(user.id)) {
      capability['nixora:agent:' + user.id] = readOnly ? readPermissions : writePermissions;
    }
    for (const id of ids) {
      if (/^[a-f0-9]{32}$/.test(id)) {
        capability['nixora:dm:' + id] = readOnly ? readPermissions : writePermissions;
        if (!readOnly) capability['nixora:rtc:' + id] = ['publish', 'subscribe'];
      }
    }
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.status(200).send(signToken('user_' + user.id.replace(/-/g, ''), capability));
  } catch (error) {
    console.error('Ably token error', error);
    return res.status(503).send('Unable to issue Ably token.');
  }
}

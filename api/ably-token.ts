import { createHmac } from 'node:crypto';
import { getOrCreateSession } from './_lib/session.js';

function b64(value: unknown) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function signToken(clientId: string) {
  const key = process.env.ABLY_API_KEY || '';
  const split = key.indexOf(':');
  if (split < 1 || split === key.length - 1) throw new Error('ABLY_API_KEY is missing or invalid.');
  const keyName = key.slice(0, split);
  const secret = key.slice(split + 1);
  const now = Math.floor(Date.now() / 1000);
  const header = b64({ alg: 'HS256', typ: 'JWT', kid: keyName });
  const payload = b64({
    iat: now,
    exp: now + 3600,
    'x-ably-capability': JSON.stringify({
      'nixora:general': ['publish', 'subscribe', 'presence', 'history'],
    }),
    'x-ably-clientId': clientId,
  });
  const input = header + '.' + payload;
  return input + '.' + createHmac('sha256', secret).update(input).digest('base64url');
}

export default function handler(req: any, res: any) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).send('Method not allowed');
  }
  try {
    const session = getOrCreateSession(req, res);
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.status(200).send(signToken(session.clientId));
  } catch {
    return res.status(500).send('Unable to issue Ably access token.');
  }
}

import { currentUser } from '../server/lib/auth.js';

const STUN_FALLBACK = [{ urls: 'stun:stun.l.google.com:19302' }];

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed.' });
  }
  try {
    const user = await currentUser(req);
    if (!user) return res.status(401).json({ error: 'Please log in.' });

    const appName = String(process.env.METERED_APP_NAME || '').trim();
    const apiKey = String(process.env.METERED_TURN_API_KEY || '').trim();
    if (!appName || !apiKey) return res.status(200).json({ iceServers: STUN_FALLBACK, turnConfigured: false });

    if (!/^[a-z0-9-]{2,50}$/i.test(appName) || apiKey.length > 256) {
      return res.status(503).json({ iceServers: STUN_FALLBACK, turnConfigured: false, warning: 'Invalid TURN configuration.' });
    }
    const url = new URL('https://' + appName + '.metered.live/api/v1/turn/credentials');
    url.searchParams.set('apiKey', apiKey);
    url.searchParams.set('region', 'india');
    const upstream = await fetch(url, { signal: AbortSignal.timeout(7000), headers: { Accept: 'application/json' } });
    if (!upstream.ok) {
      console.error('Metered TURN credential request failed:', upstream.status);
      return res.status(200).json({ iceServers: STUN_FALLBACK, turnConfigured: false });
    }
    const value = await upstream.json() as any;
    const supplied = Array.isArray(value) ? value : [];
    const safeServers = supplied.flatMap((server: any) => {
      const urls = server?.urls;
      if (!(typeof urls === 'string' || (Array.isArray(urls) && urls.every((item) => typeof item === 'string')))) return [];
      const list = Array.isArray(urls) ? urls : [urls];
      if (!list.every((item: string) => /^(stun|turn|turns):/i.test(item))) return [];
      return [{
        urls: Array.isArray(urls) ? urls : urls,
        ...(typeof server.username === 'string' ? { username: server.username } : {}),
        ...(typeof server.credential === 'string' ? { credential: server.credential } : {}),
      }];
    });
    return res.status(200).json({ iceServers: [...STUN_FALLBACK, ...safeServers], turnConfigured: safeServers.some((server: any) => String(server.urls).startsWith('turn')) });
  } catch (error) {
    console.error('RTC config error:', error);
    return res.status(200).json({ iceServers: STUN_FALLBACK, turnConfigured: false });
  }
}

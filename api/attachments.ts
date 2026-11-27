import { randomUUID } from 'node:crypto';
import { currentUser } from '../server/lib/auth.js';
import { getJson } from '../server/lib/store.js';
import { checkBodySize, enforceRateLimit, isPlainObject } from '../server/lib/security.js';

const BUCKET = 'nixora-chat';
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

function storageConfig() {
  const base = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(base) || !key) {
    throw new Error('Private image storage is not configured. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel.');
  }
  return { base, key };
}

async function isChatMember(chatId: string, userId: string) {
  if (!/^[a-f0-9]{32}$/.test(chatId)) return false;
  const chat = await getJson<any>('chat:' + chatId);
  return Boolean(chat && chat.kind === 'dm' && Array.isArray(chat.members) && chat.members.includes(userId));
}

function storageHeaders(key: string, contentType?: string) {
  return {
    Authorization: 'Bearer ' + key,
    apikey: key,
    ...(contentType ? { 'Content-Type': contentType } : {}),
  };
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (!await enforceRateLimit(req, res, { scope: 'attachment-' + String(req.method || 'unknown').toLowerCase(), limit: req.method === 'GET' ? 90 : 15, windowSeconds: 60 })) return;
  try {
    const user = await currentUser(req);
    if (!user) return res.status(401).json({ error: 'Please log in to access this image.' });
    const { base, key } = storageConfig();

    if (req.method === 'POST') {
      if (!checkBodySize(req, res, 3 * 1024 * 1024) || !isPlainObject(req.body)) {
        if (!res.headersSent) res.status(400).json({ error: 'Invalid image upload.' });
        return;
      }
      const chatId = String(req.body?.chatId || '');
      if (!await isChatMember(chatId, user.id)) return res.status(403).json({ error: 'You do not have access to this private chat.' });
      const dataUrl = String(req.body?.dataUrl || '');
      const match = dataUrl.match(/^data:image\/webp;base64,([A-Za-z0-9+/=]+)$/);
      if (!match) return res.status(400).json({ error: 'Only compressed WebP images are accepted.' });
      const bytes = Buffer.from(match[1], 'base64');
      if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) return res.status(413).json({ error: 'Image must be 2 MB or smaller after compression.' });

      const id = randomUUID();
      const path = chatId + '/' + id + '.webp';
      const response = await fetch(base + '/storage/v1/object/' + BUCKET + '/' + path.split('/').map(encodeURIComponent).join('/'), {
        method: 'POST',
        headers: { ...storageHeaders(key, 'image/webp'), 'x-upsert': 'false' },
        body: bytes,
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        console.error('Supabase image upload failed:', response.status, detail.slice(0, 300));
        return res.status(response.status === 413 ? 413 : 503).json({
          error: response.status === 404
            ? 'Create a private Supabase Storage bucket named nixora-chat first.'
            : 'Image upload failed. Check the private nixora-chat bucket and Supabase credentials.',
        });
      }
      const safeName = String(req.body?.fileName || 'image.webp').replace(/[\\/\r\n"]/g, '_').slice(0, 80) || 'image.webp';
      return res.status(200).json({ attachment: { id, mimeType: 'image/webp', fileName: safeName, bytes: bytes.length } });
    }

    if (req.method === 'GET') {
      const chatId = String(req.query?.chatId || '');
      const id = String(req.query?.id || '');
      if (!/^[0-9a-f-]{36}$/i.test(id) || !await isChatMember(chatId, user.id)) {
        return res.status(404).json({ error: 'Image not found.' });
      }
      const path = chatId + '/' + id + '.webp';
      const response = await fetch(base + '/storage/v1/object/authenticated/' + BUCKET + '/' + path.split('/').map(encodeURIComponent).join('/'), {
        headers: storageHeaders(key),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) return res.status(response.status === 404 ? 404 : 503).json({ error: 'Image is unavailable.' });
      const image = Buffer.from(await response.arrayBuffer());
      res.setHeader('Content-Type', 'image/webp');
      res.setHeader('Content-Length', String(image.length));
      res.setHeader('Content-Disposition', 'inline; filename="nixora-image.webp"');
      res.setHeader('Cache-Control', 'private, max-age=300');
      return res.status(200).send(image);
    }

    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  } catch (error) {
    console.error('Attachment API error:', error);
    return res.status(503).json({ error: error instanceof Error ? error.message : 'Image storage is unavailable.' });
  }
}

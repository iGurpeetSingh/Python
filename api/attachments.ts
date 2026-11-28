import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { get, put } from '@vercel/blob';
import { currentUser } from '../server/lib/auth.js';
import { getJson } from '../server/lib/store.js';
import { checkBodySize, enforceRateLimit, isPlainObject } from '../server/lib/security.js';

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

async function isChatMember(chatId: string, userId: string) {
  if (!/^[a-f0-9]{32}$/.test(chatId)) return false;
  const chat = await getJson<any>('chat:' + chatId);
  return Boolean(chat && chat.kind === 'dm' && Array.isArray(chat.members) && chat.members.includes(userId));
}

function imageStorageConfigured() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN);
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (!await enforceRateLimit(req, res, { scope: 'attachment-' + String(req.method || 'unknown').toLowerCase(), limit: req.method === 'GET' ? 90 : 15, windowSeconds: 60 })) return;

  try {
    const user = await currentUser(req);
    if (!user) return res.status(401).json({ error: 'Please log in to access this image.' });
    if (!imageStorageConfigured()) {
      return res.status(503).json({ error: 'Private image storage is not connected. Connect the Nixora private Vercel Blob store and redeploy.' });
    }

    if (req.method === 'POST') {
      if (user.accountStatus === 'restricted') return res.status(403).json({ error: 'इस account पर read-only restriction है। Image upload उपलब्ध नहीं है।' });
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
      if (bytes.length < 16 || bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WEBP') {
        return res.status(400).json({ error: 'Uploaded data is not a valid WebP image.' });
      }

      const id = randomUUID();
      const pathname = 'nixora-chat/' + chatId + '/' + id + '.webp';
      await put(pathname, bytes, {
        access: 'private',
        contentType: 'image/webp',
        addRandomSuffix: false,
        allowOverwrite: false,
        cacheControlMaxAge: 300,
      });

      const safeName = String(req.body?.fileName || 'image.webp').replace(/[\\/\r\n"]/g, '_').slice(0, 80) || 'image.webp';
      return res.status(200).json({
        attachment: { id, mimeType: 'image/webp', fileName: safeName, bytes: bytes.length },
      });
    }

    if (req.method === 'GET') {
      const chatId = String(req.query?.chatId || '');
      const id = String(req.query?.id || '');
      if (!/^[0-9a-f-]{36}$/i.test(id) || !await isChatMember(chatId, user.id)) {
        return res.status(404).json({ error: 'Image not found.' });
      }
      const pathname = 'nixora-chat/' + chatId + '/' + id + '.webp';
      const result = await get(pathname, { access: 'private' });
      if (!result || result.statusCode !== 200 || !result.stream) {
        return res.status(404).json({ error: 'Image not found.' });
      }

      res.setHeader('Content-Type', result.blob.contentType || 'image/webp');
      res.setHeader('Content-Disposition', 'inline; filename="nixora-image.webp"');
      res.setHeader('Cache-Control', 'private, no-store');
      Readable.fromWeb(result.stream as any).pipe(res);
      return;
    }

    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  } catch (error) {
    console.error('Attachment API error:', error);
    return res.status(503).json({
      error: error instanceof Error ? error.message : 'Image storage is unavailable.',
    });
  }
}

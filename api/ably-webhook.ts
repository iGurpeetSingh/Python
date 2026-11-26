import { createHmac, timingSafeEqual } from 'node:crypto';
import { createChatClient } from '@ably/chat';
import { createRealtimeClient, Message } from '@ably/pubsub-server';

export const config = { api: { bodyParser: false }, maxDuration: 10 };

const ROOM = 'nixora:general';
const AI_ID = 'nixora-ai-agent';

async function readBody(req: any): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += part.length;
    if (size > 1024 * 1024) throw new Error('Payload too large');
    chunks.push(part);
  }
  return Buffer.concat(chunks);
}

function verify(raw: Buffer, headers: Record<string, any>): boolean {
  const apiKey = process.env.ABLY_API_KEY || '';
  const split = apiKey.indexOf(':');
  if (split < 1 || split === apiKey.length - 1) return false;
  const keyName = apiKey.slice(0, split);
  const secret = apiKey.slice(split + 1);
  const keyHeader = String(headers['x-ably-key'] || '');
  const signature = String(headers['x-ably-signature'] || '');
  if (keyHeader !== keyName || !signature) return false;
  const expected = createHmac('sha256', secret).update(raw).digest();
  const actual = Buffer.from(signature, 'base64');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

async function groqReply(text: string, context: Array<{ role: string; content: string }>): Promise<string> {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new Error('GROQ_API_KEY is not configured.');
  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'openai/gpt-oss-120b',
      messages: [
        { role: 'system', content: 'You are Nixora AI, a helpful assistant in a shared messaging room. Reply naturally, clearly and briefly. Match the language of the latest message. Do not claim to have performed real-world actions.' },
        ...context,
        { role: 'user', content: text },
      ],
      max_completion_tokens: 350,
      temperature: 0.7,
    }),
    signal: AbortSignal.timeout(7500),
  });
  const result = await response.json() as any;
  if (!response.ok) throw new Error('Groq returned HTTP ' + response.status);
  const answer = result?.choices?.[0]?.message?.content;
  if (typeof answer !== 'string' || !answer.trim()) throw new Error('Groq returned an empty answer.');
  return answer.trim().slice(0, 3500);
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  let raw: Buffer;
  try {
    raw = await readBody(req);
  } catch {
    return res.status(413).json({ error: 'Payload too large.' });
  }

  if (!verify(raw, req.headers || {})) {
    return res.status(401).json({ error: 'Invalid Ably webhook signature.' });
  }

  let payload: any;
  try {
    payload = JSON.parse(raw.toString('utf8'));
  } catch {
    return res.status(400).json({ error: 'Invalid JSON.' });
  }

  const entries = Array.isArray(payload.items) ? payload.items : [payload];
  const groups: Array<{ channel: string; messages: any[] }> = [];
  for (const entry of entries) {
    const source = entry?.source || entry?.name || payload?.source;
    if (source && source !== 'channel.message') continue;
    const channel = String(entry?.channel || entry?.channelId || entry?.data?.channelId || payload?.channel || '');
    const rawMessages = entry?.messages || entry?.data?.messages || payload?.messages || [];
    if (channel.startsWith(ROOM) && Array.isArray(rawMessages) && rawMessages.length) {
      groups.push({ channel, messages: rawMessages });
    }
  }
  if (!groups.length) return res.status(200).json({ received: true, processed: 0 });

  const key = process.env.ABLY_API_KEY;
  if (!key) return res.status(500).json({ error: 'Ably is not configured.' });

  const realtime = createRealtimeClient({ key, clientId: AI_ID });
  const chat = createChatClient(realtime);
  let processed = 0;
  let skipped = 0;

  try {
    const room = await chat.rooms.get(ROOM);
    for (const group of groups) {
      const decoded = await Message.fromEncodedArray(group.messages) as any[];
      for (const incoming of decoded) {
        const text = incoming?.data?.text;
        const serial = String(incoming?.serial || '');
        const clientId = String(incoming?.clientId || '');
        if (typeof text !== 'string' || !text.trim() || !serial || clientId === AI_ID) {
          skipped++;
          continue;
        }

        const recent = await room.messages.history({ limit: 100 });
        const duplicate = recent.items.some((item: any) => item.metadata?.sourceSerial === serial);
        if (duplicate) {
          skipped++;
          continue;
        }

        const context = recent.items
          .filter((item: any) => item.serial !== serial)
          .slice(0, 8)
          .reverse()
          .map((item: any) => ({
            role: item.clientId === AI_ID ? 'assistant' : 'user',
            content: String(item.text || '').slice(0, 1200),
          }));

        const answer = await groqReply(text.trim().slice(0, 3000), context);
        await room.messages.send({
          text: answer,
          metadata: { senderName: 'Nixora AI', agent: true, sourceSerial: serial },
        });
        processed++;
      }
    }
    return res.status(200).json({ received: true, processed, skipped });
  } catch (error) {
    console.error('Nixora AI webhook failed:', error);
    return res.status(500).json({ error: 'Message processing failed.' });
  } finally {
    try { realtime.connection.close(); } catch { /* runtime cleanup */ }
  }
}

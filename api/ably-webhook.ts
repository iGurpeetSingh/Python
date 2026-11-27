import { createHmac, timingSafeEqual } from 'node:crypto';
import { createChatClient } from '@ably/chat';
import { createRealtimeClient, Message } from '@ably/pubsub-server';
import { getJson, redis } from './_lib/store.js';
import { sendPushToUser } from './_lib/push.js';
import { enforceRateLimit } from './_lib/security.js';

export const config = { api: { bodyParser: false }, maxDuration: 10 };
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

function verify(raw: Buffer, headers: Record<string, any>) {
  const key = process.env.ABLY_API_KEY || '';
  const split = key.indexOf(':');
  if (split < 1 || split === key.length - 1) return false;
  if (String(headers['x-ably-key'] || '') !== key.slice(0, split)) return false;
  const signature = String(headers['x-ably-signature'] || '');
  if (!signature) return false;
  const expected = createHmac('sha256', key.slice(split + 1)).update(raw).digest();
  const actual = Buffer.from(signature, 'base64');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

async function answerWithGroq(text: string, context: Array<{ role: string; content: string }>, system: string) {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new Error('Groq key is not configured.');
  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'openai/gpt-oss-120b',
      messages: [{ role: 'system', content: system }, ...context, { role: 'user', content: text }],
      max_completion_tokens: 350,
      temperature: 0.7,
    }),
    signal: AbortSignal.timeout(7000),
  });
  const data = await response.json() as any;
  if (!response.ok) throw new Error('Groq HTTP ' + response.status);
  const answer = data?.choices?.[0]?.message?.content;
  if (typeof answer !== 'string' || !answer.trim()) throw new Error('Groq returned an empty answer.');
  return answer.trim().slice(0, 3500);
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  let raw: Buffer;
  try { raw = await readBody(req); } catch { return res.status(413).json({ error: 'Payload too large' }); }
  if (!verify(raw, req.headers || {})) return res.status(401).json({ error: 'Invalid webhook signature' });
  if (!await enforceRateLimit(req, res, { scope: 'ably-webhook-ip', limit: 300, windowSeconds: 60 })) return;

  let payload: any;
  try { payload = JSON.parse(raw.toString('utf8')); } catch { return res.status(400).json({ error: 'Invalid JSON' }); }

  const items = Array.isArray(payload.items) ? payload.items : [payload];
  const events: Array<{ roomName: string; messages: any[] }> = [];
  for (const item of items) {
    if (item?.source !== 'channel.message' && item?.name !== 'channel.message') continue;
    const channelId = String(item?.channel || item?.data?.channelId || item?.channelId || '');
    const messages = item?.messages || item?.data?.messages || [];
    const roomName = channelId.replace(/::\$chat$/, '');
    // Personal AI replies are handled by the authenticated /api/agent/reply route.
    // This webhook is intentionally reserved for offline-DM automation only.
    if (/^nixora:dm:[a-f0-9]{32}$/.test(roomName) && Array.isArray(messages) && messages.length) {
      events.push({ roomName, messages });
    }
  }
  if (!events.length) return res.status(200).json({ received: true, processed: 0, skipped: 0 });

  const key = process.env.ABLY_API_KEY;
  if (!key) return res.status(503).json({ error: 'Ably not configured' });
  const realtime = createRealtimeClient({ key, clientId: AI_ID });
  const chat = createChatClient(realtime);
  let processed = 0;
  let skipped = 0;

  try {
    for (const event of events) {
      const room = await chat.rooms.get(event.roomName);
      const decoded = await Message.fromEncodedArray(event.messages) as any[];
      for (const incoming of decoded) {
        const text = String(incoming?.data?.text || '').trim().slice(0, 3000);
        const serial = String(incoming?.serial || '');
        const sender = String(incoming?.clientId || '');
        const metadata = incoming?.data?.metadata || {};
        if (!text || !serial || sender === AI_ID || metadata.agent === true) {
          skipped++;
          continue;
        }

        if (event.roomName.startsWith('nixora:dm:')) {
          const chatId = event.roomName.slice('nixora:dm:'.length);
          const conversation = await getJson<any>('chat:' + chatId);
          if (!conversation || !Array.isArray(conversation.members)) {
            skipped++;
            continue;
          }

          const recipientId = conversation.members.find((id: string) => 'user_' + id.replace(/-/g, '') !== sender);
          if (recipientId) {
            // Push is sent to the receiving account only, even when the optional offline AI is disabled.
            // The Service Worker suppresses the OS alert while a Nixora window is actively focused.
            const pushLockKey = 'nixora:webhook:push:' + serial;
            const pushLocked = await redis(['SET', pushLockKey, 'processing', 'NX', 'EX', 60]);
            if (pushLocked === 'OK') {
              try {
                await sendPushToUser(recipientId, {
                  title: String(metadata.senderName || 'New message').slice(0, 80),
                  body: text.slice(0, 160),
                  url: '/?chat=' + encodeURIComponent(chatId),
                  tag: 'nixora-dm-' + chatId,
                });
                await redis(['SET', pushLockKey, 'done', 'EX', 604800]);
              } catch (pushError) {
                try { await redis(['DEL', pushLockKey]); } catch { /* allow a later webhook retry */ }
                console.error('Nixora push notification error', pushError);
              }
            }

            // Offline AI auto-reply remains optional and independent of push notifications.
            if (conversation.agentEnabled === false) {
              skipped++;
              continue;
            }
            const present = await room.presence.get();
            const recipientClientId = 'user_' + recipientId.replace(/-/g, '');
            if (present.some((member: any) => member.clientId === recipientClientId)) {
              skipped++;
              continue;
            }
          } else {
            skipped++;
            continue;
          }
        }

        const lockKey = 'nixora:webhook:message:' + serial;
        const locked = await redis(['SET', lockKey, 'processing', 'NX', 'EX', 60]);
        if (locked !== 'OK') {
          skipped++;
          continue;
        }

        try {
          const history = await room.messages.history({ limit: 16 });
          const context = history.items
            .filter((message: any) => message.serial !== serial)
            .slice(0, 8)
            .reverse()
            .map((message: any) => ({
              role: message.clientId === AI_ID ? 'assistant' : 'user',
              content: String(message.text || '').slice(0, 1200),
            }));
          const system = 'You are Nixora AI, an optional offline assistant in a private one-to-one conversation. Reply briefly and helpfully in the language of the latest message. Do not impersonate either participant or claim real-world actions.';
          const answer = await answerWithGroq(text, context, system);
          await room.messages.send({ text: answer, metadata: { senderName: 'Nixora AI', agent: true, sourceSerial: serial } });
          await redis(['SET', lockKey, 'done', 'EX', 604800]);
          processed++;
        } catch (error) {
          try { await redis(['DEL', lockKey]); } catch { /* retry can try again */ }
          throw error;
        }
      }
    }
    return res.status(200).json({ received: true, processed, skipped });
  } catch (error) {
    console.error('Nixora webhook error', error);
    return res.status(500).json({ error: 'AI message processing failed' });
  } finally {
    try { realtime.connection.close(); } catch { /* cleanup */ }
  }
}

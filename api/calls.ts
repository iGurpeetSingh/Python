import { currentUser } from '../server/lib/auth.js';
import { createRealtimeClient } from '@ably/pubsub-server';
import { getJson, redis } from '../server/lib/store.js';
import { sendPushToUser } from '../server/lib/push.js';
import { checkBodySize, enforceRateLimit, isPlainObject } from '../server/lib/security.js';

type IncomingCallInvite = {
  chatId: string;
  callId: string;
  mode: 'voice' | 'video';
  fromUserId: string;
  callerName: string;
  sdp: RTCSessionDescriptionInit;
  createdAt: number;
};

const callKey = (userId: string, callId: string) => 'user:' + userId + ':incoming-call:' + callId;
const validId = (value: unknown) => typeof value === 'string' && /^[a-f0-9-]{32,36}$/i.test(value);

export default async function handler(req: any, res: any) {
  if (!await enforceRateLimit(req, res, { scope: 'calls-ip', limit: 60, windowSeconds: 60 })) return;
  try {
    const user = await currentUser(req);
    if (!user) return res.status(401).json({ error: 'Please log in.' });
    if (user.accountStatus === 'restricted') return res.status(403).json({ error: 'इस account पर read-only restriction है। Voice और video calls उपलब्ध नहीं हैं।' });

    if (req.method === 'GET') {
      const callId = String(req.query?.callId || '');
      if (!validId(callId)) return res.status(400).json({ error: 'Invalid call id.' });
      const invite = await getJson<IncomingCallInvite>(callKey(user.id, callId));
      if (!invite || Date.now() - invite.createdAt > 60_000) return res.status(404).json({ error: 'This incoming call has expired.' });
      const conversation = await getJson<any>('chat:' + invite.chatId);
      if (!conversation || !Array.isArray(conversation.members)
        || !conversation.members.includes(user.id) || !conversation.members.includes(invite.fromUserId)) {
        return res.status(403).json({ error: 'This call is not available to this account.' });
      }
      res.setHeader('Cache-Control', 'no-store, private');
      return res.status(200).json({
        invitation: {
          chatId: invite.chatId,
          callId: invite.callId,
          mode: invite.mode,
          fromUserId: invite.fromUserId,
          callerName: invite.callerName,
          sdp: invite.sdp,
        },
      });
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ error: 'Method not allowed.' });
    }
    if (!checkBodySize(req, res, 24_000) || !isPlainObject(req.body)) {
      if (!res.headersSent) res.status(400).json({ error: 'Invalid call request.' });
      return;
    }

    const action = String(req.body.action || '');
    const chatId = String(req.body.chatId || '');
    const callId = String(req.body.callId || '');
    if (!/^[a-f0-9]{32}$/i.test(chatId) || !validId(callId)) {
      return res.status(400).json({ error: 'Invalid chat or call id.' });
    }
    const conversation = await getJson<any>('chat:' + chatId);
    if (!conversation || !Array.isArray(conversation.members) || !conversation.members.includes(user.id)) {
      return res.status(403).json({ error: 'This private chat is not available to this account.' });
    }

    if (action === 'clear' || action === 'decline') {
      const invite = await getJson<IncomingCallInvite>(callKey(user.id, callId));
      if (action === 'decline' && invite) {
        const ablyKey = process.env.ABLY_API_KEY || '';
        if (ablyKey) {
          const realtime = createRealtimeClient({ key: ablyKey, clientId: user.id });
          try {
            const channel = realtime.channels.get('nixora:rtc:' + chatId);
            await channel.publish('rtc-signal', {
              type: 'reject',
              callId,
              mode: invite.mode,
              from: user.id,
              to: invite.fromUserId,
            });
          } finally {
            try { realtime.connection.close(); } catch { /* best-effort cleanup */ }
          }
        }
      }
      await Promise.all(conversation.members.map((memberId: string) => redis(['DEL', callKey(memberId, callId)])));
      return res.status(200).json({ cleared: true, declined: action === 'decline' });
    }

    if (action !== 'ring') return res.status(400).json({ error: 'Unknown call action.' });
    const targetUserId = String(req.body.targetUserId || '');
    const mode = req.body.mode === 'video' ? 'video' : req.body.mode === 'voice' ? 'voice' : null;
    const offer = req.body.offer;
    if (!validId(targetUserId) || targetUserId === user.id || !conversation.members.includes(targetUserId)
      || !mode || !isPlainObject(offer) || offer.type !== 'offer' || typeof offer.sdp !== 'string'
      || offer.sdp.length > 18_000) {
      return res.status(400).json({ error: 'Invalid incoming call invitation.' });
    }

    const targetUser = await getJson<any>('user:' + targetUserId);
    if (!targetUser || targetUser.accountStatus === 'restricted' || targetUser.accountStatus === 'suspended' || targetUser.accountStatus === 'removed') {
      return res.status(403).json({ error: 'Target member is not currently available for calls.' });
    }

    const invitation: IncomingCallInvite = {
      chatId,
      callId,
      mode,
      fromUserId: user.id,
      callerName: String(user.displayName || user.username || 'Nixora contact').slice(0, 64),
      sdp: { type: 'offer', sdp: offer.sdp },
      createdAt: Date.now(),
    };
    await redis(['SET', callKey(targetUserId, callId), JSON.stringify(invitation), 'EX', 60]);
    const delivered = await sendPushToUser(targetUserId, {
      kind: 'incoming-call',
      title: invitation.callerName,
      body: 'Incoming ' + mode + ' call on Nixora',
      url: '/?chat=' + encodeURIComponent(chatId) + '&incomingCall=' + encodeURIComponent(callId),
      tag: 'nixora-call-' + callId,
      urgency: 'high',
      callId,
      chatId,
      mode,
    });
    return res.status(200).json({ ringSent: true, backgroundAlertDelivered: delivered > 0 });
  } catch (error) {
    console.error('Nixora call notification error', error);
    return res.status(503).json({ error: 'Call notification service is temporarily unavailable.' });
  }
}

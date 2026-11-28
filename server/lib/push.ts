import webpush from 'web-push';
import { getSet, redis } from './store.js';

export type PushSubscriptionRecord = {
  endpoint: string;
  expirationTime?: number | null;
  keys: { p256dh: string; auth: string };
  createdAt?: number;
  preferences?: { vibration: boolean };
};

export type PushPayload = {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  urgency?: 'very-low' | 'low' | 'normal' | 'high';
  kind?: 'message' | 'incoming-call';
  callId?: string;
  chatId?: string;
  mode?: 'voice' | 'video';
  vibrationEnabled?: boolean;
};

const subscriptionKey = (userId: string) => 'user:' + userId + ':push-subscriptions';

function configureWebPush() {
  const publicKey = process.env.VAPID_PUBLIC_KEY || '';
  const privateKey = process.env.VAPID_PRIVATE_KEY || '';
  const subject = process.env.VAPID_SUBJECT || 'https://python-puce-nine.vercel.app';
  if (!publicKey || !privateKey) return false;
  webpush.setVapidDetails(subject, publicKey, privateKey);
  return true;
}

function parseSubscription(raw: string): PushSubscriptionRecord | null {
  try {
    const value = JSON.parse(raw) as PushSubscriptionRecord;
    if (!value.endpoint || !value.keys?.p256dh || !value.keys?.auth) return null;
    return value;
  } catch {
    return null;
  }
}

export async function savePushSubscription(userId: string, subscription: PushSubscriptionRecord) {
  const key = subscriptionKey(userId);
  const existing = await getSet(key);
  const records = existing.map(parseSubscription).filter((item): item is PushSubscriptionRecord => Boolean(item));
  for (const old of records.filter((item) => item.endpoint === subscription.endpoint)) {
    await redis(['SREM', key, JSON.stringify(old)]);
  }
  const normalized: PushSubscriptionRecord = {
    endpoint: subscription.endpoint,
    expirationTime: subscription.expirationTime ?? null,
    keys: { p256dh: subscription.keys.p256dh, auth: subscription.keys.auth },
    createdAt: Date.now(),
    preferences: { vibration: subscription.preferences?.vibration !== false },
  };
  await redis(['SADD', key, JSON.stringify(normalized)]);
  const all = (await getSet(key)).map(parseSubscription).filter((item): item is PushSubscriptionRecord => Boolean(item));
  if (all.length > 10) {
    all.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    for (const old of all.slice(0, all.length - 10)) {
      await redis(['SREM', key, JSON.stringify(old)]);
    }
  }
}

export async function updatePushSubscriptionPreferences(userId: string, endpoint: string, preferences: { vibration: boolean }): Promise<boolean> {
  const key = subscriptionKey(userId);
  const existing = await getSet(key);
  let updated = false;
  for (const raw of existing) {
    const subscription = parseSubscription(raw);
    if (subscription?.endpoint !== endpoint) continue;
    await redis(['SREM', key, raw]);
    await redis(['SADD', key, JSON.stringify({ ...subscription, preferences })]);
    updated = true;
  }
  return updated;
}

export async function removePushSubscription(userId: string, endpoint: string) {
  const key = subscriptionKey(userId);
  const existing = await getSet(key);
  for (const raw of existing) {
    const subscription = parseSubscription(raw);
    if (subscription?.endpoint === endpoint) await redis(['SREM', key, raw]);
  }
}

export async function sendPushToUser(userId: string, payload: PushPayload): Promise<number> {
  if (!configureWebPush()) return 0;
  const key = subscriptionKey(userId);
  const existing = await getSet(key);
  const results = await Promise.all(existing.map(async (raw) => {
    const subscription = parseSubscription(raw);
    if (!subscription) {
      await redis(['SREM', key, raw]);
      return false;
    }
    try {
      await webpush.sendNotification(subscription, JSON.stringify({
        ...payload,
        vibrationEnabled: subscription.preferences?.vibration !== false,
      }), {
        TTL: 90,
        urgency: payload.urgency || 'normal',
      });
      return true;
    } catch (error: any) {
      const statusCode = Number(error?.statusCode || error?.status || 0);
      if (statusCode === 404 || statusCode === 410) {
        await redis(['SREM', key, raw]);
      } else {
        console.error('Nixora push delivery failed', statusCode || error);
      }
      return false;
    }
  }));
  return results.filter(Boolean).length;
}

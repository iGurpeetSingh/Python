import { createChatClient } from '@ably/chat';
import { createClient } from '@ably/pubsub-device';

export const pubsubClient = createClient({
  authCallback: async (_params, callback) => {
    try {
      const response = await fetch('/api/ably-token', { method:'GET', credentials:'include', cache:'no-store' });
      if (!response.ok) throw new Error('Please log in to connect to Nixora.');
      callback(null, await response.text());
    } catch (error) {
      callback(error instanceof Error ? error.message : 'Ably authentication failed.', null);
    }
  },
});
export const chatClient = createChatClient(pubsubClient);

export function getRtcSignalChannel(chatId: string) {
  return pubsubClient.channels.get('nixora:rtc:' + chatId);
}

import { createChatClient } from '@ably/chat';
import { createClient } from '@ably/pubsub-device';

export const pubsubClient = createClient({
  authCallback: async (_params, callback) => {
    try {
      const response = await fetch('/api/ably-token', {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
      });
      if (!response.ok) throw new Error('Ably authentication failed (' + response.status + ').');
      callback(null, await response.text());
    } catch (error) {
      callback(error instanceof Error ? error : new Error('Ably authentication failed.'), null);
    }
  },
});

export const chatClient = createChatClient(pubsubClient);

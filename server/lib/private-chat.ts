import { createHash } from 'node:crypto';
import { addToSet, getJson, setJson } from './store.js';
import type { User } from './auth.js';
import { isNixoraOwner } from './owner.js';

export type PrivateChatSummary = {
  id: string;
  kind: 'dm';
  members: string[];
  createdAt: number;
  agentEnabled: boolean;
  agentEnabledByUser: Record<string, boolean>;
  lastMessage: string;
};

export async function ensurePrivateChat(owner: User, other: User): Promise<{ id: string; created: boolean }> {
  if (!owner?.id || !other?.id || owner.id === other.id) throw new Error('A different registered member is required.');
  const id = createHash('sha256').update([owner.id, other.id].sort().join(':')).digest('hex').slice(0, 32);
  const existing = await getJson<PrivateChatSummary>('chat:' + id);
  const record: PrivateChatSummary = existing || {
    id,
    kind: 'dm',
    members: [owner.id, other.id],
    createdAt: Date.now(),
    agentEnabled: isNixoraOwner(owner.id) || isNixoraOwner(other.id),
    agentEnabledByUser: {
      [owner.id]: isNixoraOwner(owner.id),
      [other.id]: isNixoraOwner(other.id),
    },
    lastMessage: '',
  };
  if (!Array.isArray(record.members) || !record.members.includes(owner.id) || !record.members.includes(other.id) || record.members.length !== 2) {
    throw new Error('Private chat membership validation failed.');
  }
  await setJson('chat:' + id, record);
  await addToSet('user:' + owner.id + ':chats', id);
  await addToSet('user:' + other.id + ':chats', id);
  return { id, created: !existing };
}

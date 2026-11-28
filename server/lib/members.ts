import { getJson, getSet, redis } from './store.js';

export type DirectoryUser = {
  id: string;
  username: string;
  displayName: string;
  createdAt: number;
  lastLoginAt?: number;
  avatarUrl?: string;
  accountStatus?: 'active' | 'restricted' | 'suspended' | 'removed';
  moderationReason?: string;
  moderatedAt?: number;
};

export type MemberDirectoryItem = {
  id: string;
  uid: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  createdAt: number;
  lastLoginAt: number | null;
  friendStatus: 'added' | 'not-added';
  accountStatus: 'active' | 'restricted' | 'suspended' | 'removed';
  moderationReason: string;
  moderatedAt: number | null;
};

export type MemberDirectoryResult = {
  members: MemberDirectoryItem[];
  counts: {
    totalRegistered: number;
    addedFriends: number;
    notAdded: number;
    newToday: number;
    newThisWeek: number;
    active: number;
    restricted: number;
    suspended: number;
    removed: number;
  };
  indexing: boolean;
  page: number;
  pageSize: number;
  hasMore: boolean;
};

const MEMBER_INDEX_KEY = 'nixora:members:index:v1';
const MEMBER_BACKFILL_CURSOR_KEY = 'nixora:members:index:v1:cursor';
const MEMBER_BACKFILL_DONE_KEY = 'nixora:members:index:v1:done';
const MEMBER_BACKFILL_LOCK_KEY = 'nixora:members:index:v1:lock';

function parseUser(value: unknown): DirectoryUser | null {
  if (typeof value !== 'string') return null;
  try {
    const parsed = JSON.parse(value) as DirectoryUser;
    if (!parsed || typeof parsed.id !== 'string'
      || !/^[a-f0-9-]{36}$/i.test(parsed.id)
      || typeof parsed.username !== 'string'
      || typeof parsed.displayName !== 'string'
      || !Number.isFinite(Number(parsed.createdAt))) return null;
    return {
      id: parsed.id,
      username: parsed.username,
      displayName: parsed.displayName,
      createdAt: Number(parsed.createdAt),
      lastLoginAt: Number.isFinite(Number(parsed.lastLoginAt)) ? Number(parsed.lastLoginAt) : undefined,
      avatarUrl: typeof parsed.avatarUrl === 'string' ? parsed.avatarUrl : '',
      accountStatus: parsed.accountStatus === 'restricted' || parsed.accountStatus === 'suspended' || parsed.accountStatus === 'removed' ? parsed.accountStatus : 'active',
      moderationReason: typeof parsed.moderationReason === 'string' ? parsed.moderationReason.slice(0, 200) : '',
      moderatedAt: Number.isFinite(Number(parsed.moderatedAt)) ? Number(parsed.moderatedAt) : undefined,
    };
  } catch {
    return null;
  }
}

function parseJsonValue<T>(value: unknown): T | null {
  if (typeof value !== 'string') return null;
  try { return JSON.parse(value) as T; } catch { return null; }
}

export async function recordMemberIndex(userId: string, createdAt: number): Promise<void> {
  if (!/^[a-f0-9-]{36}$/i.test(userId)) return;
  await redis(['ZADD', MEMBER_INDEX_KEY, Math.max(0, Math.floor(createdAt)), userId]);
}

/**
 * Gradually indexes accounts created before the global member directory existed.
 * One request scans a bounded number of key batches so the API stays within its
 * serverless execution budget. Only exact user:<uuid> records are indexed.
 */
async function backfillMemberIndexBatch(): Promise<boolean> {
  const done = await redis(['GET', MEMBER_BACKFILL_DONE_KEY]);
  if (done === '1') return false;

  const acquired = await redis(['SET', MEMBER_BACKFILL_LOCK_KEY, '1', 'NX', 'EX', 18]);
  if (acquired !== 'OK') return true;

  let cursor = String(await redis(['GET', MEMBER_BACKFILL_CURSOR_KEY]) || '0');
  try {
    for (let page = 0; page < 8; page += 1) {
      const scan = await redis(['SCAN', cursor, 'MATCH', 'user:*', 'COUNT', 200]);
      if (!Array.isArray(scan) || scan.length < 2 || !Array.isArray(scan[1])) {
        throw new Error('Member directory migration returned an invalid SCAN response.');
      }
      cursor = String(scan[0]);
      const userKeys = (scan[1] as unknown[])
        .map(String)
        .filter((key) => /^user:[a-f0-9-]{36}$/i.test(key));
      if (userKeys.length) {
        const values = await redis(['MGET', ...userKeys]);
        if (!Array.isArray(values)) throw new Error('Member directory migration returned invalid account records.');
        const indexed = values
          .map(parseUser)
          .filter((user): user is DirectoryUser => Boolean(user))
          .flatMap((user) => [user.createdAt, user.id]);
        if (indexed.length) await redis(['ZADD', MEMBER_INDEX_KEY, ...indexed]);
      }
      if (cursor === '0') {
        await redis(['SET', MEMBER_BACKFILL_DONE_KEY, '1']);
        await redis(['DEL', MEMBER_BACKFILL_CURSOR_KEY]);
        return false;
      }
      await redis(['SET', MEMBER_BACKFILL_CURSOR_KEY, cursor]);
    }
    return true;
  } finally {
    await redis(['DEL', MEMBER_BACKFILL_LOCK_KEY]).catch(() => undefined);
  }
}

async function getFriendIds(ownerId: string): Promise<Set<string>> {
  const chatIds = await getSet('user:' + ownerId + ':chats');
  const directChatIds = chatIds.filter((id) => /^[a-f0-9]{32}$/i.test(id));
  if (!directChatIds.length) return new Set();

  const records = await redis(['MGET', ...directChatIds.map((id) => 'chat:' + id)]);
  if (!Array.isArray(records)) return new Set();
  const friends = new Set<string>();
  for (const raw of records) {
    const chat = parseJsonValue<{ members?: unknown }>(raw);
    if (!Array.isArray(chat?.members) || !chat.members.includes(ownerId)) continue;
    const friendId = chat.members.find((memberId): memberId is string => typeof memberId === 'string' && memberId !== ownerId);
    if (friendId && /^[a-f0-9-]{36}$/i.test(friendId)) friends.add(friendId);
  }
  return friends;
}

export async function getRegisteredMembers(
  ownerId: string,
  options: { includeRemoved?: boolean } = {},
): Promise<DirectoryUser[]> {
  await backfillMemberIndexBatch();
  const ids = await redis(['ZREVRANGE', MEMBER_INDEX_KEY, 0, 9999]);
  if (!Array.isArray(ids) || !ids.length) return [];
  const memberIds = ids.map(String).filter((id) => id !== ownerId && /^[a-f0-9-]{36}$/i.test(id));
  if (!memberIds.length) return [];
  const rawUsers = await redis(['MGET', ...memberIds.map((id) => 'user:' + id)]);
  if (!Array.isArray(rawUsers)) return [];
  return rawUsers.map(parseUser).filter((user): user is DirectoryUser =>
    Boolean(user && user.id !== ownerId && (options.includeRemoved || user.accountStatus !== 'removed')),
  ).sort((a, b) => b.createdAt - a.createdAt);
}

export async function getMemberDirectory(
  ownerId: string,
  options: { search?: string; status?: 'all' | 'added' | 'not-added'; accountStatus?: 'all' | 'active' | 'restricted' | 'suspended' | 'removed'; page?: number; pageSize?: number } = {},
): Promise<MemberDirectoryResult> {
  const [indexing, rawTotal, friends, allUsers] = await Promise.all([
    backfillMemberIndexBatch(),
    redis(['ZCARD', MEMBER_INDEX_KEY]),
    getFriendIds(ownerId),
    getRegisteredMembers(ownerId, { includeRemoved: true }),
  ]);

  const totalFromIndex = Math.max(0, Number(rawTotal || 0) - (await redis(['ZSCORE', MEMBER_INDEX_KEY, ownerId]) !== null ? 1 : 0));
  const totalRegistered = Math.max(allUsers.length, totalFromIndex);
  const normalizedFriends = new Set([...friends].filter((id) => allUsers.some((member) => member.id === id)));
  const addedFriends = normalizedFriends.size;
  const now = Date.now();
  const indiaDateParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(now));
  const indiaDate = Object.fromEntries(indiaDateParts.map((part) => [part.type, part.value]));
  const todayStart = Date.parse(indiaDate.year + '-' + indiaDate.month + '-' + indiaDate.day + 'T00:00:00+05:30');
  const newToday = allUsers.filter((member) => member.createdAt >= todayStart && member.createdAt <= now).length;
  const newThisWeek = allUsers.filter((member) => member.createdAt >= now - 7 * 24 * 60 * 60 * 1000).length;

  const query = String(options.search || '').trim().toLowerCase().replace(/^@/, '');
  const status = options.status || 'all';
  const accountStatus = options.accountStatus || 'all';
  const filtered = allUsers.filter((member) => {
    const memberStatus = member.accountStatus || 'active';
    if (accountStatus !== 'all' && memberStatus !== accountStatus) return false;
    const isAdded = normalizedFriends.has(member.id);
    if (status === 'added' && !isAdded) return false;
    if (status === 'not-added' && isAdded) return false;
    if (!query) return true;
    const uid = 'usr-' + member.id.replace(/-/g, '').toLowerCase();
    return member.username.toLowerCase().includes(query)
      || member.displayName.toLowerCase().includes(query)
      || uid.includes(query)
      || member.id.replace(/-/g, '').toLowerCase().includes(query.replace(/^usr-/, '').replace(/-/g, ''));
  });
  const pageSize = Math.min(100, Math.max(1, Math.floor(options.pageSize || 30)));
  const page = Math.max(1, Math.floor(options.page || 1));
  const start = (page - 1) * pageSize;

  return {
    members: filtered.slice(start, start + pageSize).map((member) => ({
      id: member.id,
      uid: 'USR-' + member.id.replace(/-/g, '').toUpperCase(),
      username: member.username,
      displayName: member.displayName,
      avatarUrl: member.avatarUrl || '',
      createdAt: member.createdAt,
      lastLoginAt: member.lastLoginAt || null,
      friendStatus: normalizedFriends.has(member.id) ? 'added' : 'not-added',
      accountStatus: member.accountStatus || 'active',
      moderationReason: member.moderationReason || '',
      moderatedAt: member.moderatedAt || null,
    })),
    counts: {
      totalRegistered,
      addedFriends,
      notAdded: Math.max(0, totalRegistered - addedFriends),
      newToday,
      newThisWeek,
      active: allUsers.filter((member) => (member.accountStatus || 'active') === 'active').length,
      restricted: allUsers.filter((member) => member.accountStatus === 'restricted').length,
      suspended: allUsers.filter((member) => member.accountStatus === 'suspended').length,
      removed: allUsers.filter((member) => member.accountStatus === 'removed').length,
    },
    indexing,
    page,
    pageSize,
    hasMore: start + pageSize < filtered.length,
  };
}

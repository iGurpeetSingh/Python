import { randomBytes } from 'node:crypto';
import { currentUser, hashPassword, type User } from '../lib/auth.js';
import { getJson, setJson } from '../lib/store.js';
import { getRegisteredMembers } from '../lib/members.js';
import { isNixoraOwner } from '../lib/owner.js';
import { checkBodySize, enforceRateLimit, isPlainObject } from '../lib/security.js';

type StoredAccount = User & { lastLoginAt?: number; passwordChangedAt?: number };
type AccountSummary = { id: string; username: string; displayName: string; createdAt: number; lastLoginAt?: number };

function publicAccount(user: AccountSummary) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    createdAt: user.createdAt,
    lastLoginAt: Number.isFinite(Number(user.lastLoginAt)) ? Number(user.lastLoginAt) : null,
  };
}

export default async function handler(req: any, res: any) {
  if (!await enforceRateLimit(req, res, { scope: 'account-details-ip', limit: 60, windowSeconds: 60 })) return;

  try {
    const owner = await currentUser(req);
    if (!owner) return res.status(401).json({ error: 'Please log in.' });
    if (!isNixoraOwner(owner.id)) return res.status(403).json({ error: 'Account Details is only available to the Nixora owner.' });
    if (!await enforceRateLimit(req, res, { scope: 'account-details-owner', identity: owner.id, keyMode: 'identity', limit: 60, windowSeconds: 60 })) return;

    if (req.method === 'GET') {
      const query = String(req.query?.q || '').trim().toLowerCase().replace(/^@/, '').slice(0, 80);
      const page = Math.max(1, Math.floor(Number(req.query?.page || 1)));
      const pageSize = Math.min(100, Math.max(1, Math.floor(Number(req.query?.pageSize || 25))));
      const [members, ownerRecord] = await Promise.all([
        getRegisteredMembers(owner.id),
        getJson<StoredAccount>('user:' + owner.id),
      ]);
      const allAccounts = [...members, ...(ownerRecord ? [ownerRecord] : [])]
        .filter((account) => account && typeof account.id === 'string')
        .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
      const filtered = query
        ? allAccounts.filter((account) => account.username.toLowerCase().includes(query) || account.displayName.toLowerCase().includes(query))
        : allAccounts;
      const start = (page - 1) * pageSize;
      res.setHeader('Cache-Control', 'no-store, private');
      return res.status(200).json({
        accounts: filtered.slice(start, start + pageSize).map(publicAccount),
        total: filtered.length,
        page,
        pageSize,
        hasMore: start + pageSize < filtered.length,
      });
    }

    if (req.method === 'POST') {
      if (!checkBodySize(req, res, 2048) || !isPlainObject(req.body)) {
        if (!res.headersSent) res.status(400).json({ error: 'Invalid account action.' });
        return;
      }
      if (String(req.body.action || '') !== 'reset-password') {
        return res.status(400).json({ error: 'Unsupported account action.' });
      }
      const userId = String(req.body.userId || '').trim();
      if (!/^[a-f0-9-]{36}$/i.test(userId)) return res.status(400).json({ error: 'Invalid account ID.' });
      if (!await enforceRateLimit(req, res, { scope: 'account-password-reset', identity: userId, keyMode: 'identity', limit: 3, windowSeconds: 900 })) return;

      const target = await getJson<StoredAccount>('user:' + userId);
      if (!target) return res.status(404).json({ error: 'Account not found.' });

      const temporaryPassword = randomBytes(18).toString('base64url');
      const password = hashPassword(temporaryPassword);
      await setJson('user:' + userId, {
        ...target,
        passwordHash: password.salt + ':' + password.hash,
        passwordChangedAt: Date.now(),
      });
      res.setHeader('Cache-Control', 'no-store, private');
      return res.status(200).json({
        ok: true,
        userId,
        temporaryPassword,
        shownOnce: true,
      });
    }

    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  } catch (error) {
    console.error('Account Details error', error);
    return res.status(503).json({ error: 'Account Details service temporarily unavailable.' });
  }
}

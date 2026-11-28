import { useEffect, useState } from 'react';
import { ArrowLeft, Check, Copy, Eye, EyeOff, KeyRound, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import './account-details.css';

type AccountRecord = {
  id: string;
  uid: string;
  username: string;
  displayName: string;
  createdAt: number;
  lastLoginAt: number | null;
};

type AccountResponse = {
  accounts: AccountRecord[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
};

async function request<T>(method: 'GET' | 'POST', url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    credentials: 'include',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json().catch(() => ({})) as { error?: string };
  if (!response.ok) throw new Error(data.error || `Request failed (HTTP ${response.status}).`);
  return data as T;
}

function formatDate(value: number | null) {
  if (!value || !Number.isFinite(value)) return 'अभी तक नहीं';
  return new Date(value).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export default function AccountDetailsPage({ onBack }: { onBack: () => void }) {
  const [accounts, setAccounts] = useState<AccountRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [busyId, setBusyId] = useState('');
  const [temporaryPasswords, setTemporaryPasswords] = useState<Record<string, string>>({});
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState('');
  const [copiedUid, setCopiedUid] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError('');
      const query = new URLSearchParams({ q: search, page: String(page), pageSize: '25' });
      request<AccountResponse>('GET', '/api/chats?action=account-details&' + query.toString())
        .then((result) => {
          if (cancelled) return;
          setAccounts(result.accounts || []);
          setTotal(result.total || 0);
        })
        .catch((reason) => {
          if (!cancelled) setError(reason instanceof Error ? reason.message : 'Account list load नहीं हो पाई।');
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [page, search, refreshKey]);

  async function resetPassword(account: AccountRecord) {
    const confirmed = window.confirm('@' + account.username + ' का password reset करके नया temporary password बनाना है? पुराना password तुरंत काम करना बंद कर देगा।');
    if (!confirmed) return;
    setBusyId(account.id);
    setError('');
    setSuccess('');
    setCopiedId('');
    try {
      const result = await request<{ temporaryPassword: string; uid: string; expiresAt: number }>(
        'POST',
        '/api/chats?action=account-details',
        { action: 'reset-password', userId: account.id },
      );
      setTemporaryPasswords((current) => ({ ...current, [account.id]: result.temporaryPassword }));
      setRevealed((current) => ({ ...current, [account.id]: false }));
      setSuccess('@' + account.username + ' (' + account.uid + ') का नया temporary password बन गया है। यह 30 मिनट में expire होगा; पहली login पर यूज़र को permanent password सेट करना होगा।');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Password reset नहीं हो पाया।');
    } finally {
      setBusyId('');
    }
  }

  async function copyUid(account: AccountRecord) {
    try {
      await navigator.clipboard.writeText(account.uid);
      setCopiedUid(account.id);
    } catch {
      setError('UID copy नहीं हो पाई। इसे manually select करके copy करें।');
    }
  }

  async function copyPassword(accountId: string) {
    const value = temporaryPasswords[accountId];
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(accountId);
    } catch {
      setError('Clipboard access नहीं मिला। Password को reveal करके manually copy करें।');
    }
  }

  return (
    <main className="nx-account-page">
      <header className="nx-account-heading">
        <button className="nx-account-back" type="button" onClick={onBack} aria-label="Back to chats">
          <ArrowLeft size={18} />
        </button>
        <div className="nx-account-title">
          <span className="nx-account-eyebrow">NIXORA ADMINISTRATION</span>
          <h1>Account Details</h1>
          <p>सभी registered accounts की जानकारी और सुरक्षित password reset</p>
        </div>
        <button className="nx-account-refresh" type="button" onClick={() => setRefreshKey((value) => value + 1)} disabled={loading}>
          <RefreshCw size={16} /> <span>Refresh</span>
        </button>
      </header>

      <section className="nx-account-security-note">
        <ShieldCheck size={19} />
        <div>
          <b>Passwords सुरक्षित हैं</b>
          <span>पुराना password किसी को भी पढ़कर नहीं दिखाया जाता। जरूरत पड़ने पर नया temporary password generate किया जा सकता है और वह सिर्फ एक बार इस पेज पर दिखेगा।</span>
        </div>
      </section>

      <section className="nx-account-toolbar">
        <label className="nx-account-search">
          <Search size={17} />
          <input
            value={search}
            onChange={(event) => { setSearch(event.target.value); setPage(1); }}
            placeholder="UID, name या username से account खोजें…"
            aria-label="Search accounts"
          />
        </label>
        <span className="nx-account-total">{total.toLocaleString('en-IN')} accounts</span>
      </section>

      {error && <div className="nx-account-alert error" role="alert">{error}</div>}
      {success && <div className="nx-account-alert success" role="status">{success}</div>}

      <section className="nx-account-list" aria-live="polite">
        {loading ? (
          <div className="nx-account-empty">Account details load हो रही हैं…</div>
        ) : accounts.length === 0 ? (
          <div className="nx-account-empty">इस search में कोई account नहीं मिला।</div>
        ) : accounts.map((account) => {
          const temporaryPassword = temporaryPasswords[account.id];
          const isRevealed = Boolean(revealed[account.id]);
          return (
            <article className="nx-account-card" key={account.id}>
              <div className="nx-account-card-main">
                <div className="nx-account-avatar">{(account.displayName || account.username).slice(0, 1).toUpperCase()}</div>
                <div className="nx-account-identity">
                  <b>{account.displayName}</b>
                  <span>@{account.username}</span>
                </div>
                <span className="nx-account-status">REGISTERED</span>
              </div>

              <div className="nx-account-meta">
                <div className="nx-account-uid-field">
                  <small>UID</small>
                  <span><b>{account.uid}</b><button type="button" className="nx-account-uid-copy" onClick={() => void copyUid(account)} title="Copy UID" aria-label="Copy account UID">{copiedUid === account.id ? <Check size={13} /> : <Copy size={13} />}</button></span>
                </div>
                <div><small>Username</small><b>@{account.username}</b></div>
                <div><small>Created</small><b>{formatDate(account.createdAt)}</b></div>
                <div><small>Last login</small><b>{formatDate(account.lastLoginAt)}</b></div>
              </div>

              <div className="nx-account-password-row">
                <div className="nx-account-password-copy">
                  <small>Password</small>
                  <div className="nx-account-password-value">
                    <code>{temporaryPassword && isRevealed ? temporaryPassword : '••••••••••••'}</code>
                    {temporaryPassword && (
                      <>
                        <button
                          type="button"
                          className="nx-account-eye"
                          onClick={() => setRevealed((current) => ({ ...current, [account.id]: !current[account.id] }))}
                          aria-label={isRevealed ? 'Hide temporary password' : 'Show temporary password'}
                          title={isRevealed ? 'Hide password' : 'Show password'}
                        >{isRevealed ? <EyeOff size={16} /> : <Eye size={16} />}</button>
                        <button
                          type="button"
                          className="nx-account-copy"
                          onClick={() => void copyPassword(account.id)}
                          aria-label="Copy temporary password"
                          title="Copy temporary password"
                        >{copiedId === account.id ? <Check size={16} /> : <Copy size={16} />}</button>
                      </>
                    )}
                  </div>
                  <span>{temporaryPassword ? 'Temporary password · 30 मिनट में expire · पहली login पर बदलना जरूरी' : 'Existing password recover नहीं किया जा सकता'}</span>
                </div>
                <button
                  type="button"
                  className="nx-account-reset"
                  onClick={() => void resetPassword(account)}
                  disabled={busyId === account.id}
                >
                  <KeyRound size={16} />
                  {busyId === account.id ? 'Generating…' : temporaryPassword ? 'Generate new password' : 'Reset password'}
                </button>
              </div>
            </article>
          );
        })}
      </section>

      <footer className="nx-account-pagination">
        <span>Page {page} · {accounts.length} shown</span>
        <div>
          <button type="button" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={page <= 1 || loading}>Previous</button>
          <button type="button" onClick={() => setPage((value) => value + 1)} disabled={loading || accounts.length < 25}>Next</button>
        </div>
      </footer>
    </main>
  );
}

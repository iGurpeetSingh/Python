import { createChatClient } from '@ably/chat';
import { createRealtimeClient } from '@ably/pubsub-server';
import { getJson, redis, setJson } from './store.js';
import { isNixoraOwner } from './owner.js';
import { sendPushToUser } from './push.js';
import { checkBodySize, enforceRateLimit, isPlainObject } from './security.js';

export const config = { maxDuration: 25 };

const AI_ID = 'nixora-ai-agent';
const STATE_PREFIX = 'nixora:agent-new-code-fix:';
const MODEL = '@cf/google/gemma-4-26b-a4b-it';

type DiagnosticCheck = {
  id: string;
  label: string;
  status: 'ok' | 'warning' | 'missing';
  detail: string;
};

type CodeFixState = {
  enabled: boolean;
  updatedAt: number;
  lastScanAt: number | null;
  lastStatus: 'idle' | 'healthy' | 'warning' | 'error';
  lastReport: string;
  lastAnalysis: string;
  lastChecks: DiagnosticCheck[];
  lastHealthDigest: string;
  reportDelivered: boolean;
};

type CodeFixActivity = {
  active: boolean;
  line: string;
  status: 'idle' | 'running' | 'complete' | 'error';
  updatedAt: number;
  startedAt: number | null;
  finishedAt: number | null;
};



function activityKey(userId: string) {
  return STATE_PREFIX + 'activity:' + userId;
}

function defaultActivity(): CodeFixActivity {
  return {
    active: false,
    line: 'SYSTEM STANDBY — WAITING FOR WORK',
    status: 'idle',
    updatedAt: Date.now(),
    startedAt: null,
    finishedAt: null,
  };
}

async function saveActivity(userId: string, activity: CodeFixActivity) {
  await redis(['SET', activityKey(userId), JSON.stringify(activity), 'EX', 3600]);
}

function stateKey(userId: string) {
  return STATE_PREFIX + userId;
}

function defaultState(): CodeFixState {
  return {
    enabled: false,
    updatedAt: Date.now(),
    lastScanAt: null,
    lastStatus: 'idle',
    lastReport: '',
    lastAnalysis: '',
    lastChecks: [],
    lastHealthDigest: '',
    reportDelivered: false,
  };
}

function integrations() {
  return {
    cloudflareAiConfigured: Boolean(process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN),
    personalGuriConfigured: Boolean(process.env.ABLY_API_KEY && process.env.GROQ_API_KEY),
    storageConfigured: Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN),
    codeRepositoryConnected: Boolean(process.env.CODE_FIX_GITHUB_TOKEN),
    isolatedRunnerConnected: Boolean(process.env.CODE_FIX_SANDBOX_URL && process.env.CODE_FIX_SANDBOX_TOKEN),
    // Repository write + sandbox execution and verified patch workflow have not been implemented yet.
    autoFixReady: false,
    monitoringMode: 'browser-session',
    scanIntervalSeconds: 60,
  };
}

function buildReport(checks: DiagnosticCheck[], analysis: string, enabled: boolean, scanAt: number, aiError = '') {
  const warnings = checks.filter((check) => check.status !== 'ok');
  const lines = [
    'AGENT NEW CODE FIX — SYSTEM DIAGNOSTIC REPORT',
    'Time: ' + new Date(scanAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) + ' (IST)',
    'Monitoring: ' + (enabled ? 'ON' : 'OFF'),
    'Result: ' + (warnings.length ? 'Attention required' : 'Configured services look healthy'),
    '',
    'Checks:',
    ...checks.map((check) => (check.status === 'ok' ? '✓ ' : '⚠ ') + check.label + ': ' + check.detail),
    '',
    'Cloudflare AI Review:',
    analysis || (aiError ? 'AI review unavailable: ' + aiError : 'AI review not run.'),
    '',
    'Code changes: NONE. This version checks runtime configuration and storage connectivity only.',
    'Auto-fix: Not enabled yet. A GitHub write integration, isolated build/test runner, and verified patch workflow are still required.',
    'Monitoring scope: Scans run while the Nixora browser session is open. Closing the app stops browser-triggered scans.',
  ];
  return lines.join('\n');
}

async function reviewWithWorkersAI(checks: DiagnosticCheck[]) {
  const accountId = String(process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  const token = String(process.env.CLOUDFLARE_API_TOKEN || '').trim();
  if (!accountId || !token) throw new Error('Cloudflare Workers AI credentials are missing in this deployment environment.');

  const response = await fetch(
    'https://api.cloudflare.com/client/v4/accounts/' + encodeURIComponent(accountId) + '/ai/run/' + MODEL,
    {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messages: [
          {
            role: 'system',
            content: [
              'You are Agent New Code Fix, Nixora’s diagnostic reviewer.',
              'Review only the supplied runtime configuration and connectivity checks.',
              'Do not claim to have read source code, inspected browser errors, fixed bugs, edited files, run tests, or deployed code.',
              'Clearly distinguish healthy checks from missing integrations. Give concise next steps in Hinglish.',
              'Do not ask for or reveal credentials. Do not invent missing data.',
            ].join(' '),
          },
          { role: 'user', content: 'Review these Nixora checks and give a concise diagnostic summary:\n' + JSON.stringify(checks) },
        ],
        max_tokens: 260,
        temperature: 0.2,
      }),
      signal: AbortSignal.timeout(18000),
    },
  );

  const data = await response.json() as any;
  if (!response.ok || data?.success === false) {
    const detail = String(data?.errors?.[0]?.message || data?.error?.message || 'Workers AI request failed.').slice(0, 220);
    throw new Error('Cloudflare Workers AI HTTP ' + response.status + ': ' + detail);
  }
  const answer = data?.result?.response
    || data?.result?.choices?.[0]?.message?.content
    || data?.result?.output_text;
  if (typeof answer !== 'string' || !answer.trim()) throw new Error('Workers AI returned an empty diagnostic response.');
  return answer.trim().slice(0, 1800);
}

async function deliverToPersonalGuri(userId: string, report: string) {
  const key = process.env.ABLY_API_KEY;
  if (!key) throw new Error('Ably is not configured; report could not be sent to Personal Guri.');
  const realtime = createRealtimeClient({ key, clientId: AI_ID });
  try {
    const chat = createChatClient(realtime);
    const room = await chat.rooms.get('nixora:agent:' + userId);
    await room.messages.send({
      text: report,
      metadata: {
        senderName: 'Agent New Code Fix',
        agent: true,
        source: 'agent-new-code-fix',
        agentAction: 'diagnostic-report',
      },
    });
  } finally {
    try { realtime.connection.close(); } catch { /* connection cleanup */ }
  }
}

async function runDiagnostic(userId: string, previous: CodeFixState, silent: boolean, progress: (line: string) => Promise<void>) {
  const scanAt = Date.now();
  const checks: DiagnosticCheck[] = [];
  const check = (id: string, label: string, status: DiagnosticCheck['status'], detail: string) => {
    checks.push({ id, label, status, detail });
  };

  await progress('Checking secure storage connection');
  try {
    const ping = await redis(['PING']);
    check('storage', 'Upstash Redis', ping === 'PONG' ? 'ok' : 'warning', ping === 'PONG' ? 'Connection successful' : 'Unexpected PING response');
  } catch (error) {
    check('storage', 'Upstash Redis', 'warning', error instanceof Error ? error.message.slice(0, 180) : 'Storage check failed');
  }

  await progress('Checking connected services');
  const env = integrations();
  check('cloudflare', 'Cloudflare Workers AI', env.cloudflareAiConfigured ? 'ok' : 'missing',
    env.cloudflareAiConfigured ? 'Account ID and API token are configured for this environment' : 'CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN is missing');
  check('ably', 'Personal Guri message channel', process.env.ABLY_API_KEY ? 'ok' : 'missing',
    process.env.ABLY_API_KEY ? 'Ably server credential is configured' : 'ABLY_API_KEY is missing');
  check('guri-model', 'Personal Guri model', process.env.GROQ_API_KEY ? 'ok' : 'missing',
    process.env.GROQ_API_KEY ? 'Guri model credential is configured' : 'GROQ_API_KEY is missing');
  check('github', 'GitHub repository access', env.codeRepositoryConnected ? 'ok' : 'missing',
    env.codeRepositoryConnected ? 'A server-side repository credential is present' : 'No CODE_FIX_GITHUB_TOKEN is configured; source files cannot be patched by this agent');
  check('sandbox', 'Isolated build/test runner', env.isolatedRunnerConnected ? 'ok' : 'missing',
    env.isolatedRunnerConnected ? 'Runner credentials are present; verified patch execution is still not enabled' : 'No isolated code runner is configured');

  const digest = JSON.stringify(checks.map(({ id, status, detail }) => ({ id, status, detail })));
  const changed = digest !== previous.lastHealthDigest;
  if (silent && !changed) {
    await progress('No health changes detected');
    const unchanged: CodeFixState = { ...previous, lastScanAt: scanAt, lastChecks: checks, updatedAt: scanAt };
    await setJson(stateKey(userId), unchanged);
    return { state: unchanged, skippedReport: true };
  }

  await progress('Reviewing diagnostics with Cloudflare AI');
  let analysis = '';
  let aiError = '';
  try {
    analysis = await reviewWithWorkersAI(checks);
  } catch (error) {
    aiError = error instanceof Error ? error.message.slice(0, 220) : 'Workers AI diagnostic failed';
  }

  const hasWarning = checks.some((item) => item.status !== 'ok');
  const report = buildReport(checks, analysis, previous.enabled, scanAt, aiError);
  const next: CodeFixState = {
    ...previous,
    lastScanAt: scanAt,
    lastStatus: aiError ? 'error' : hasWarning ? 'warning' : 'healthy',
    lastReport: report,
    lastAnalysis: analysis,
    lastChecks: checks,
    lastHealthDigest: digest,
    updatedAt: scanAt,
    reportDelivered: false,
  };

  await progress('Sending report to Personal Guri');
  try {
    await deliverToPersonalGuri(userId, report);
    next.reportDelivered = true;
    try {
      await sendPushToUser(userId, {
        title: 'Agent New Code Fix',
        body: report.slice(0, 150),
        url: '/?chat=' + encodeURIComponent('agent:' + userId),
        tag: 'nixora-code-fix-report',
      });
    } catch (error) {
      console.error('Code Fix report push notification failed', error);
    }
  } catch (error) {
    console.error('Code Fix report delivery failed', error);
  }

  await progress('Saving diagnostic result');
  await setJson(stateKey(userId), next);
  return { state: next, skippedReport: false };
}

export async function handleAgentCodeFix(owner: any, req: any, res: any) {
  if (!owner?.id || !isNixoraOwner(owner.id)) return res.status(403).json({ error: 'Agent New Code Fix is available only to the Nixora Owner.' });
  if (owner.accountStatus === 'restricted') return res.status(403).json({ error: 'This account is read-only.' });

  if (req.method === 'GET') {
    if (!await enforceRateLimit(req, res, { scope: 'code-fix-status', identity: owner.id, keyMode: 'identity', limit: 90, windowSeconds: 60 })) return;
    try {
      const [savedState, savedActivity] = await Promise.all([
        getJson<CodeFixState>(stateKey(owner.id)),
        getJson<CodeFixActivity>(activityKey(owner.id)),
      ]);
      res.setHeader('Cache-Control', 'no-store, private');
      return res.status(200).json({ state: savedState || defaultState(), activity: savedActivity || defaultActivity(), integrations: integrations() });
    } catch {
      return res.status(503).json({ error: 'Code Fix status storage is temporarily unavailable.' });
    }
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }
  if (!checkBodySize(req, res, 1024) || !isPlainObject(req.body)) {
    if (!res.headersSent) res.status(400).json({ error: 'Invalid Agent New Code Fix request.' });
    return;
  }
  if (!await enforceRateLimit(req, res, { scope: 'code-fix-actions', identity: owner.id, keyMode: 'identity', limit: 20, windowSeconds: 300 })) return;

  const action = String(req.body.action || '');
  try {
    const state = await getJson<CodeFixState>(stateKey(owner.id)) || defaultState();
    if (action === 'enable' || action === 'disable') {
      const next = { ...state, enabled: action === 'enable', updatedAt: Date.now() };
      await setJson(stateKey(owner.id), next);
      res.setHeader('Cache-Control', 'no-store, private');
      return res.status(200).json({ state: next, integrations: integrations() });
    }
    if (action !== 'scan') return res.status(400).json({ error: 'Choose enable, disable or scan.' });

    const lock = await redis(['SET', STATE_PREFIX + 'scan-lock:' + owner.id, '1', 'NX', 'EX', 90]);
    if (lock !== 'OK') {
      const activity = await getJson<CodeFixActivity>(activityKey(owner.id)) || defaultActivity();
      return res.status(202).json({ state, activity, integrations: integrations(), skippedReport: true, busy: true });
    }

    const startedAt = Date.now();
    let activity: CodeFixActivity = {
      active: true,
      line: 'Starting diagnostic scan',
      status: 'running',
      updatedAt: startedAt,
      startedAt,
      finishedAt: null,
    };
    const progress = async (line: string) => {
      activity = { ...activity, active: true, line, status: 'running', updatedAt: Date.now() };
      await saveActivity(owner.id, activity);
    };

    try {
      await saveActivity(owner.id, activity);
      const result = await runDiagnostic(owner.id, state, req.body.silent === true, progress);
      const finishedAt = Date.now();
      activity = {
        ...activity,
        active: false,
        line: result.skippedReport ? 'Scan complete — no health changes' : 'Diagnostic complete — system is idle',
        status: 'complete',
        updatedAt: finishedAt,
        finishedAt,
      };
      await saveActivity(owner.id, activity);
      res.setHeader('Cache-Control', 'no-store, private');
      return res.status(200).json({ ...result, activity, integrations: integrations() });
    } catch (error) {
      const finishedAt = Date.now();
      activity = {
        ...activity,
        active: false,
        line: 'Diagnostic stopped — check the error details',
        status: 'error',
        updatedAt: finishedAt,
        finishedAt,
      };
      await saveActivity(owner.id, activity).catch(() => undefined);
      throw error;
    } finally {
      try { await redis(['DEL', STATE_PREFIX + 'scan-lock:' + owner.id]); } catch { /* lock expires automatically */ }
    }
  } catch (error) {
    console.error('Agent New Code Fix request failed', error);
    return res.status(503).json({ error: error instanceof Error ? error.message : 'Agent New Code Fix is temporarily unavailable.' });
  }
}

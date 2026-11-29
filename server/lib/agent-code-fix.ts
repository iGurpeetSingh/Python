import { createChatClient } from '@ably/chat';
import { createRealtimeClient } from '@ably/pubsub-server';
import { getJson, redis, setJson } from './store.js';
import { isNixoraOwner } from './owner.js';
import { sendPushToUser } from './push.js';
import { checkBodySize, enforceRateLimit, isPlainObject } from './security.js';
import { CODEBASE_INDEX } from '../generated/codebase-index.js';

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

type DiagnosticActivity = {
  active: boolean;
  line: string;
  status: 'idle' | 'running' | 'complete' | 'error';
  updatedAt: number;
  startedAt: number | null;
  finishedAt: number | null;
};

type SourceScanFinding = {
  path: string;
  line: number;
  severity: 'critical' | 'high' | 'medium' | 'low';
  rule: string;
  evidence: string;
  reason: string;
};

type SourceScanReport = {
  status: 'complete' | 'partial';
  scannedAt: number;
  filesScanned: number;
  totalFiles: number;
  bytesScanned: number;
  skippedFiles: number;
  redactedFiles: number;
  findings: SourceScanFinding[];
  aiReview: string;
  aiReviewStatus: 'complete' | 'unavailable' | 'not-needed';
  scope: string;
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
  lastSourceScan: SourceScanReport | null;
  activity: DiagnosticActivity;
};

function stateKey(userId: string) {
  return STATE_PREFIX + userId;
}

function idleActivity(): DiagnosticActivity {
  const now = Date.now();
  return { active: false, line: 'SYSTEM STANDBY — WAITING FOR WORK', status: 'idle', updatedAt: now, startedAt: null, finishedAt: null };
}

async function persistActivity(userId: string, state: CodeFixState, activity: DiagnosticActivity): Promise<CodeFixState> {
  const next = { ...state, activity, updatedAt: Date.now() };
  await setJson(stateKey(userId), next);
  return next;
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
    lastSourceScan: null,
    activity: idleActivity(),
  };
}

function integrations() {
  return {
    cloudflareAiConfigured: Boolean(process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN),
    groqAiConfigured: Boolean(process.env.GROQ_API_KEY),
    personalGuriConfigured: Boolean(process.env.ABLY_API_KEY && process.env.GROQ_API_KEY),
    storageConfigured: Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN),
    codeRepositoryConnected: Boolean(process.env.CODE_FIX_GITHUB_TOKEN),
    codebaseSnapshotReady: CODEBASE_INDEX.fileCount > 0,
    codebaseFileCount: CODEBASE_INDEX.fileCount,
    codebaseTotalBytes: CODEBASE_INDEX.totalBytes,
    githubActionsWorkflowInstalled: CODEBASE_INDEX.files.some((file) => file.path === '.github/workflows/agent-code-fix-verification.yml'),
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
    'Diagnostic AI Review (Cloudflare Workers AI or Groq fallback):',
    analysis || (aiError ? 'AI review unavailable: ' + aiError : 'AI review not run.'),
    '',
    'Source-code analysis: NOT RUN. This diagnostic does not clone or inspect repository files, dependencies, tests, or build output.',
    'Code changes: NONE. This version checks runtime configuration and storage connectivity only.',
    'Auto-fix: Not enabled yet. A GitHub write integration, isolated build/test runner, and verified patch workflow are still required.',
    'Monitoring scope: Scans run while the Nixora browser session is open. Closing the app stops browser-triggered scans.',
  ];
  return lines.join('\n');
}

async function reviewWithConfiguredAI(checks: DiagnosticCheck[]) {
  const accountId = String(process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  const cloudflareToken = String(process.env.CLOUDFLARE_API_TOKEN || '').trim();
  const groqKey = String(process.env.GROQ_API_KEY || '').trim();
  const useCloudflare = Boolean(accountId && cloudflareToken);
  if (!useCloudflare && !groqKey) {
    throw new Error('No diagnostic AI provider is configured. Configure Cloudflare Workers AI or GROQ_API_KEY.');
  }

  const systemPrompt = [
    'You are Agent New Code Fix, Nixora’s diagnostic reviewer.',
    'MANDATORY RULES: READ, INSPECT, UNDERSTAND, PLAN, IMPLEMENT only with explicit owner authorization, TEST, VERIFY, REPORT.',
    'Preserve all existing working functionality, architecture, UI, data, routes, authentication, messaging, notifications and calling. Never change calling or unrelated modules.',
    'Never guess, invent facts, delete or rewrite working code, introduce duplicate components, hardcode fake success, or claim an unverified fix.',
    'Default to read-only inspection. Report severity, evidence, root cause, affected behavior and the smallest safe proposed fix. Ask the owner before destructive, broad, security-sensitive or data-changing work.',
    'Follow the repository SSOT Chain, Cyborg Repo rules and NoDelete policy. Workflow: READ → INSPECT → UNDERSTAND → PLAN → IMPLEMENT → TEST → VERIFY → REPORT.',
    'Review only the supplied runtime configuration and connectivity checks.',
    'This diagnostic agent is read-only. Do not claim to have read source code, inspected browser errors, fixed bugs, edited files, run tests, or deployed code.',
    'Clearly distinguish healthy checks from missing integrations. Give concise next steps in Hinglish.',
    'Do not ask for or reveal credentials. Do not invent missing data.',
  ].join(' ');

  const endpoint = useCloudflare
    ? 'https://api.cloudflare.com/client/v4/accounts/' + encodeURIComponent(accountId) + '/ai/run/' + MODEL
    : 'https://api.groq.com/openai/v1/chat/completions';
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + (useCloudflare ? cloudflareToken : groqKey),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(useCloudflare ? {
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: 'Review these Nixora checks and give a concise diagnostic summary:\\n' + JSON.stringify(checks) },
      ],
      max_tokens: 260,
      temperature: 0.2,
    } : {
      model: 'openai/gpt-oss-120b',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: 'Review these Nixora checks and give a concise diagnostic summary:\\n' + JSON.stringify(checks) },
      ],
      max_completion_tokens: 260,
      temperature: 0.2,
    }),
    signal: AbortSignal.timeout(18000),
  });

  const data = await response.json() as any;
  if (!response.ok || (useCloudflare && data?.success === false)) {
    const detail = String(data?.errors?.[0]?.message || data?.error?.message || 'Diagnostic AI request failed.').slice(0, 220);
    throw new Error((useCloudflare ? 'Cloudflare Workers AI' : 'Groq diagnostic AI') + ' HTTP ' + response.status + ': ' + detail);
  }
  const answer = useCloudflare
    ? data?.result?.response || data?.result?.choices?.[0]?.message?.content || data?.result?.output_text
    : data?.choices?.[0]?.message?.content;
  if (typeof answer !== 'string' || !answer.trim()) throw new Error('Diagnostic AI returned an empty response.');
  return answer.trim().slice(0, 1800);
}

type EmbeddedSourceFile = { path: string; content: string; bytes: number; lineCount: number; sha256: string };

function inspectEmbeddedSource(files: EmbeddedSourceFile[]): SourceScanFinding[] {
  const findings: SourceScanFinding[] = [];
  const seen = new Set<string>();
  const rules: Array<{ id: string; severity: SourceScanFinding['severity']; pattern: RegExp; reason: string }> = [
    { id: 'dynamic-eval', severity: 'critical', pattern: /\beval\s*\(/, reason: 'Dynamic eval can execute untrusted input and bypass normal code boundaries.' },
    { id: 'dynamic-function', severity: 'high', pattern: /\bnew\s+Function\s*\(/, reason: 'Dynamic Function construction can execute generated strings and needs security review.' },
    { id: 'unsafe-html', severity: 'medium', pattern: /dangerouslySetInnerHTML|\.innerHTML\s*=/, reason: 'Direct HTML injection requires proof that the value is safely sanitized.' },
    { id: 'typescript-check-disabled', severity: 'medium', pattern: /@ts-nocheck|@ts-ignore/, reason: 'TypeScript checking is suppressed at this location; verify that the suppression is narrow and justified.' },
    { id: 'debugger-statement', severity: 'low', pattern: /\bdebugger\s*;?/, reason: 'A debugger statement appears in shipped source and may interrupt developer tools.' },
  ];
  for (const file of files) {
    const extension = file.path.split('.').pop()?.toLowerCase() || '';
    if (!['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'kt', 'kts', 'py'].includes(extension)) continue;
    const lines = file.content.split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      for (const rule of rules) {
        if (!rule.pattern.test(line)) continue;
        const key = file.path + ':' + (index + 1) + ':' + rule.id;
        if (seen.has(key)) continue;
        seen.add(key);
        findings.push({
          path: file.path,
          line: index + 1,
          severity: rule.severity,
          rule: rule.id,
          evidence: line.trim().slice(0, 220),
          reason: rule.reason,
        });
        if (findings.length >= 150) return findings;
      }
    }
  }
  return findings;
}

async function reviewSourceSignals(findings: SourceScanFinding[], metadata: { fileCount: number; totalBytes: number; skippedFiles: number }) {
  if (!findings.length) {
    return { review: 'Full embedded source snapshot was scanned by the deterministic rules. No configured high-signal code-risk patterns were found. This does not prove the application is bug-free.', status: 'not-needed' as const };
  }
  const accountId = String(process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  const cloudflareToken = String(process.env.CLOUDFLARE_API_TOKEN || '').trim();
  const groqKey = String(process.env.GROQ_API_KEY || '').trim();
  const useCloudflare = Boolean(accountId && cloudflareToken);
  if (!useCloudflare && !groqKey) {
    return { review: 'Source rules completed, but AI interpretation is unavailable because no diagnostic AI provider is configured.', status: 'unavailable' as const };
  }
  const systemPrompt = [
    'You are Agent New Code Fix, a cautious source-code reviewer.',
    'Review only the exact static-analysis evidence supplied by the repository scanner.',
    'Treat every finding as a candidate, not a confirmed bug. Distinguish exploitable defects from safe patterns and false positives.',
    'Never invent surrounding code, line numbers, user impact, or runtime behavior. Do not claim to have run tests.',
    'Preserve all existing functionality, routes, authentication, messaging, notifications and calling. Never recommend changing calling/voice/video-call code unless the supplied evidence proves a direct issue and the owner separately authorizes it.',
    'Follow SSOT Chain, Cyborg Repo, NoDelete and minimal-change rules. No source edits are permitted during this read-only scan.',
    'Return concise Hinglish review: confirmed risks, false positives, what evidence is still needed, and the safest next step.',
  ].join(' ');
  const userContent = JSON.stringify({ snapshot: metadata, candidateFindings: findings.slice(0, 40) });
  const endpoint = useCloudflare
    ? 'https://api.cloudflare.com/client/v4/accounts/' + encodeURIComponent(accountId) + '/ai/run/' + MODEL
    : 'https://api.groq.com/openai/v1/chat/completions';
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + (useCloudflare ? cloudflareToken : groqKey),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(useCloudflare ? {
      messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userContent }],
      max_tokens: 900,
      temperature: 0.1,
    } : {
      model: 'openai/gpt-oss-120b',
      messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userContent }],
      max_completion_tokens: 900,
      temperature: 0.1,
    }),
    signal: AbortSignal.timeout(18000),
  });
  const data = await response.json() as any;
  if (!response.ok || (useCloudflare && data?.success === false)) {
    const detail = String(data?.errors?.[0]?.message || data?.error?.message || 'AI source review failed.').slice(0, 180);
    throw new Error('Source review AI HTTP ' + response.status + ': ' + detail);
  }
  const answer = useCloudflare
    ? data?.result?.response || data?.result?.choices?.[0]?.message?.content || data?.result?.output_text
    : data?.choices?.[0]?.message?.content;
  if (typeof answer !== 'string' || !answer.trim()) throw new Error('Source review AI returned an empty response.');
  return { review: answer.trim().slice(0, 2600), status: 'complete' as const };
}

async function runSourceCodeScan(userId: string, previous: CodeFixState) {
  const startedAt = Date.now();
  let working = await persistActivity(userId, previous, {
    active: true, line: 'Loading embedded project source snapshot', status: 'running',
    updatedAt: startedAt, startedAt, finishedAt: null,
  });
  const files = CODEBASE_INDEX.files as readonly EmbeddedSourceFile[];
  if (!files.length) throw new Error('Project source snapshot is empty. Run a fresh build so the prebuild source-index generator can package repository files.');
  working = await persistActivity(userId, working, {
    active: true, line: 'Scanning all indexed source files for code-risk patterns', status: 'running',
    updatedAt: Date.now(), startedAt, finishedAt: null,
  });
  const findings = inspectEmbeddedSource(files as EmbeddedSourceFile[]);
  let aiReview = '';
  let aiReviewStatus: SourceScanReport['aiReviewStatus'] = 'not-needed';
  if (findings.length) {
    working = await persistActivity(userId, working, {
      active: true, line: 'Reviewing evidence-backed source findings with configured AI', status: 'running',
      updatedAt: Date.now(), startedAt, finishedAt: null,
    });
    try {
      const review = await reviewSourceSignals(findings, {
        fileCount: CODEBASE_INDEX.fileCount,
        totalBytes: CODEBASE_INDEX.totalBytes,
        skippedFiles: CODEBASE_INDEX.skippedFiles,
      });
      aiReview = review.review;
      aiReviewStatus = review.status;
    } catch (error) {
      aiReview = error instanceof Error ? error.message.slice(0, 220) : 'AI source review unavailable.';
      aiReviewStatus = 'unavailable';
    }
  } else {
    aiReview = 'No high-signal static findings were produced, so AI interpretation was not needed.';
  }
  const finishedAt = Date.now();
  const report: SourceScanReport = {
    status: CODEBASE_INDEX.skippedFiles > 0 ? 'partial' : 'complete',
    scannedAt: finishedAt,
    filesScanned: files.length,
    totalFiles: CODEBASE_INDEX.fileCount,
    bytesScanned: CODEBASE_INDEX.totalBytes,
    skippedFiles: CODEBASE_INDEX.skippedFiles,
    redactedFiles: CODEBASE_INDEX.redactedValues,
    findings,
    aiReview,
    aiReviewStatus,
    scope: 'Read-only scan of the build-time embedded repository snapshot. Eligible text/source files are included; environment files, credentials, dependency folders, build outputs, binaries and oversized files are excluded. Static rules cover dynamic execution, direct HTML injection, TypeScript suppression and debugger statements. This is not a full semantic proof or an automated test run.',
  };
  const next: CodeFixState = {
    ...working,
    lastSourceScan: report,
    updatedAt: finishedAt,
    activity: {
      active: false,
      line: findings.length ? 'SOURCE SCAN COMPLETE — REVIEW FINDINGS' : 'SOURCE SCAN COMPLETE — NO HIGH-SIGNAL PATTERNS',
      status: 'complete',
      updatedAt: finishedAt,
      startedAt,
      finishedAt,
    },
  };
  await setJson(stateKey(userId), next);
  return next;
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

async function runDiagnostic(userId: string, previous: CodeFixState, silent: boolean) {
  const scanAt = Date.now();
  const startedAt = previous.activity?.startedAt || scanAt;
  let working = previous;
  const progress = async (line: string) => {
    working = await persistActivity(userId, working, {
      active: true, line, status: 'running', updatedAt: Date.now(), startedAt, finishedAt: null,
    });
  };
  const checks: DiagnosticCheck[] = [];
  await progress('Checking Redis storage connectivity');
  const check = (id: string, label: string, status: DiagnosticCheck['status'], detail: string) => {
    checks.push({ id, label, status, detail });
  };

  try {
    const ping = await redis(['PING']);
    check('storage', 'Upstash Redis', ping === 'PONG' ? 'ok' : 'warning', ping === 'PONG' ? 'Connection successful' : 'Unexpected PING response');
  } catch (error) {
    check('storage', 'Upstash Redis', 'warning', error instanceof Error ? error.message.slice(0, 180) : 'Storage check failed');
  }

  await progress('Checking AI, messaging, GitHub and sandbox integrations');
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
    const finishedAt = Date.now();
    const unchanged: CodeFixState = {
      ...working, lastScanAt: scanAt, lastChecks: checks, updatedAt: finishedAt,
      activity: { active: false, line: 'DIAGNOSTIC COMPLETE — NO CONFIGURATION CHANGES', status: 'complete', updatedAt: finishedAt, startedAt, finishedAt },
    };
    await setJson(stateKey(userId), unchanged);
    return { state: unchanged, skippedReport: true };
  }

  let analysis = '';
  let aiError = '';
  await progress('Requesting Cloudflare Workers AI diagnostic review');
  try {
    analysis = await reviewWithConfiguredAI(checks);
  } catch (error) {
    aiError = error instanceof Error ? error.message.slice(0, 220) : 'Workers AI diagnostic failed';
  }

  const hasWarning = checks.some((item) => item.status !== 'ok');
  const report = buildReport(checks, analysis, previous.enabled, scanAt, aiError);
  await progress('Delivering diagnostic report to Personal Guri');
  const finishedAt = Date.now();
  const activity: DiagnosticActivity = {
    active: false,
    line: aiError ? 'DIAGNOSTIC COMPLETE — AI REVIEW UNAVAILABLE' : hasWarning ? 'DIAGNOSTIC COMPLETE — ATTENTION REQUIRED' : 'DIAGNOSTIC COMPLETE — CONFIGURATION CHECKS PASSED',
    status: aiError ? 'error' : 'complete',
    updatedAt: finishedAt,
    startedAt,
    finishedAt,
  };
  const next: CodeFixState = {
    ...working,
    lastScanAt: scanAt,
    lastStatus: aiError ? 'error' : hasWarning ? 'warning' : 'healthy',
    lastReport: report,
    lastAnalysis: analysis,
    lastChecks: checks,
    lastHealthDigest: digest,
    updatedAt: scanAt,
    reportDelivered: false,
    activity,
  };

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

  await setJson(stateKey(userId), next);
  return { state: next, skippedReport: false };
}

export async function handleAgentCodeFix(owner: any, req: any, res: any) {
  if (!owner?.id || !isNixoraOwner(owner.id)) return res.status(403).json({ error: 'Agent New Code Fix is available only to the Nixora Owner.' });
  if (owner.accountStatus === 'restricted') return res.status(403).json({ error: 'This account is read-only.' });

  if (req.method === 'GET') {
    if (!await enforceRateLimit(req, res, { scope: 'code-fix-status', identity: owner.id, keyMode: 'identity', limit: 90, windowSeconds: 60 })) return;
    try {
      const stored = await getJson<CodeFixState>(stateKey(owner.id));
      const state = stored ? { ...stored, activity: stored.activity || idleActivity() } : defaultState();
      res.setHeader('Cache-Control', 'no-store, private');
      return res.status(200).json({ state, activity: state.activity, integrations: integrations() });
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
    const stored = await getJson<CodeFixState>(stateKey(owner.id));
    const state = stored ? { ...stored, activity: stored.activity || idleActivity() } : defaultState();
    if (action === 'enable' || action === 'disable') {
      const now = Date.now();
      const activity = action === 'disable'
        ? { active: false, line: 'MONITORING DISABLED — SYSTEM IDLE', status: 'complete' as const, updatedAt: now, startedAt: state.activity.startedAt, finishedAt: now }
        : state.activity;
      const next = { ...state, enabled: action === 'enable', activity, updatedAt: now };
      await setJson(stateKey(owner.id), next);
      res.setHeader('Cache-Control', 'no-store, private');
      return res.status(200).json({ state: next, activity: next.activity, integrations: integrations() });
    }
    if (action === 'source-scan') {
      const lock = await redis(['SET', STATE_PREFIX + 'scan-lock:' + owner.id, '1', 'NX', 'EX', 90]);
      if (lock !== 'OK') return res.status(202).json({ state, activity: state.activity, integrations: integrations(), busy: true });
      try {
        const startedAt = Date.now();
        const scanState = await persistActivity(owner.id, state, {
          active: true, line: 'Starting read-only source-code scan', status: 'running',
          updatedAt: startedAt, startedAt, finishedAt: null,
        });
        const next = await runSourceCodeScan(owner.id, scanState);
        res.setHeader('Cache-Control', 'no-store, private');
        return res.status(200).json({ state: next, activity: next.activity, integrations: integrations() });
      } finally {
        try { await redis(['DEL', STATE_PREFIX + 'scan-lock:' + owner.id]); } catch { /* lock expires automatically */ }
      }
    }
    if (action !== 'scan') return res.status(400).json({ error: 'Choose enable, disable, scan or source-scan.' });

    const lock = await redis(['SET', STATE_PREFIX + 'scan-lock:' + owner.id, '1', 'NX', 'EX', 90]);
    if (lock !== 'OK') return res.status(202).json({ state, activity: state.activity, integrations: integrations(), skippedReport: true, busy: true });

    try {
      const startedAt = Date.now();
      const scanState = await persistActivity(owner.id, state, {
        active: true, line: 'Starting diagnostic scan', status: 'running', updatedAt: startedAt, startedAt, finishedAt: null,
      });
      const result = await runDiagnostic(owner.id, scanState, req.body.silent === true);
      res.setHeader('Cache-Control', 'no-store, private');
      return res.status(200).json({ ...result, activity: result.state.activity, integrations: integrations() });
    } finally {
      try { await redis(['DEL', STATE_PREFIX + 'scan-lock:' + owner.id]); } catch { /* lock expires automatically */ }
    }
  } catch (error) {
    console.error('Agent New Code Fix request failed', error);
    const message = error instanceof Error ? error.message : 'Agent New Code Fix is temporarily unavailable.';
    try {
      const stored = await getJson<CodeFixState>(stateKey(owner.id));
      if (stored) {
        const now = Date.now();
        const activity: DiagnosticActivity = { active: false, line: 'DIAGNOSTIC ERROR — ' + message.slice(0, 120), status: 'error', updatedAt: now, startedAt: stored.activity?.startedAt || null, finishedAt: now };
        const failed = { ...stored, activity, updatedAt: now };
        await setJson(stateKey(owner.id), failed);
        return res.status(503).json({ error: message, state: failed, activity, integrations: integrations() });
      }
    } catch { /* preserve the original diagnostic failure */ }
    return res.status(503).json({ error: message, activity: idleActivity(), integrations: integrations() });
  }
}

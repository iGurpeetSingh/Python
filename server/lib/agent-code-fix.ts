import { createHash, randomBytes } from 'node:crypto';
import { createChatClient } from '@ably/chat';
import { createRealtimeClient } from '@ably/pubsub-server';
import { getJson, redis, setJson } from './store.js';
import { isNixoraOwner } from './owner.js';
import { sendPushToUser } from './push.js';
import { checkBodySize, enforceRateLimit, isPlainObject } from './security.js';
import { CODEBASE_INDEX } from '../generated/codebase-index.js';

export const config = { maxDuration: 60 };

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

type PatchProposalMeta = {
  id: string;
  path: string;
  line: number;
  summary: string;
  confidence: number;
  diffPreview: string;
  status: 'ready' | 'not-recommended' | 'submitted' | 'error';
  branch: string | null;
  pullRequestUrl: string | null;
  pullRequestNumber: number | null;
  ciStatus: 'not-started' | 'queued' | 'running' | 'success' | 'failure' | 'unknown';
  createdAt: number;
};

type StoredPatchProposal = PatchProposalMeta & {
  fixedContent: string;
  originalSha256: string;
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
  lastPatchProposal: PatchProposalMeta | null;
  activity: DiagnosticActivity;
};

function stateKey(userId: string) {
  return STATE_PREFIX + userId;
}

function proposalKey(userId: string) {
  return STATE_PREFIX + 'proposal:' + userId;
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
    lastPatchProposal: null,
    activity: idleActivity(),
  };
}

function integrations() {
  const githubActionsWorkflowInstalled = CODEBASE_INDEX.files.some((file) => file.path === '.github/workflows/agent-code-fix-verification.yml');
  const codeRepositoryConnected = Boolean(process.env.CODE_FIX_GITHUB_TOKEN);
  const isolatedRunnerConnected = codeRepositoryConnected && githubActionsWorkflowInstalled;
  return {
    cloudflareAiConfigured: Boolean(process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN),
    groqAiConfigured: Boolean(process.env.GROQ_API_KEY),
    personalGuriConfigured: Boolean(process.env.ABLY_API_KEY && process.env.GROQ_API_KEY),
    storageConfigured: Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN),
    codeRepositoryConnected,
    codebaseSnapshotReady: CODEBASE_INDEX.fileCount > 0,
    codebaseFileCount: CODEBASE_INDEX.fileCount,
    codebaseTotalBytes: CODEBASE_INDEX.totalBytes,
    githubActionsWorkflowInstalled,
    isolatedRunnerConnected,
    autoFixReady: Boolean(process.env.GROQ_API_KEY && isolatedRunnerConnected),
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
      if (file.path === 'server/lib/agent-code-fix.ts' && line.includes('pattern: /')) continue;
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
  await redis(['DEL', proposalKey(userId)]);
  const report: SourceScanReport = {
    status: CODEBASE_INDEX.skippedFiles > 0 ? 'partial' : 'complete',
    scannedAt: finishedAt,
    filesScanned: files.length,
    totalFiles: CODEBASE_INDEX.fileCount + CODEBASE_INDEX.skippedFiles,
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
    lastPatchProposal: null,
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

const GITHUB_OWNER = 'iGurpeetSingh';
const GITHUB_REPO = 'Python';
const GITHUB_BASE_BRANCH = 'feature/agent-new-code-fix';

async function githubApiRequest(apiPath: string, method = 'GET', body?: Record<string, unknown>) {
  const token = String(process.env.CODE_FIX_GITHUB_TOKEN || '').trim();
  if (!token) throw new Error('GitHub write permission is not configured. Add CODE_FIX_GITHUB_TOKEN to the Vercel project environment; do not paste the token into chat.');
  const response = await fetch('https://api.github.com' + apiPath, {
    method,
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(12000),
  });
  const data = await response.json().catch(() => ({})) as any;
  if (!response.ok) {
    const detail = String(data?.message || 'GitHub API request failed.').slice(0, 180);
    throw new Error('GitHub API HTTP ' + response.status + ': ' + detail);
  }
  return data;
}

function createDiffPreview(before: string, after: string) {
  const oldLines = before.split(/\r?\n/);
  const newLines = after.split(/\r?\n/);
  let prefix = 0;
  while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) prefix += 1;
  let suffix = 0;
  while (suffix < oldLines.length - prefix && suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]) suffix += 1;
  const removed = oldLines.slice(prefix, oldLines.length - suffix);
  const added = newLines.slice(prefix, newLines.length - suffix);
  return ['--- original', '+++ proposed', '@@ lines ' + (prefix + 1) + ' @@',
    ...removed.map((line) => '-' + line), ...added.map((line) => '+' + line)].join('\n').slice(0, 7000);
}

async function generatePatchProposal(userId: string, state: CodeFixState, pathValue: unknown, lineValue: unknown) {
  const filePath = String(pathValue || '').trim();
  const line = Number(lineValue);
  if (!filePath || !Number.isInteger(line) || line < 1) throw new Error('Choose a valid source finding first.');
  if (/(call|voice|video)/i.test(filePath)) throw new Error('Calling, voice and video-call files are protected and cannot be changed by this Agent.');
  const finding = state.lastSourceScan?.findings.find((item) => item.path === filePath && item.line === line);
  if (!finding) throw new Error('This finding is not part of the latest source scan. Run a fresh scan first.');
  const files = CODEBASE_INDEX.files as readonly EmbeddedSourceFile[];
  const file = files.find((item) => item.path === filePath);
  if (!file) throw new Error('The selected file is not present in the embedded source snapshot.');
  if (file.content.includes('[REDACTED]')) throw new Error('This file contains redacted sensitive values and cannot be used for automatic patch generation.');
  if (file.bytes > 55 * 1024) throw new Error('This file is too large for a safe single-file patch proposal.');
  const apiKey = String(process.env.GROQ_API_KEY || '').trim();
  if (!apiKey) throw new Error('Groq is not configured for source patch generation.');
  await redis(['DEL', proposalKey(userId)]);
  state = { ...state, lastPatchProposal: null };
  await setJson(stateKey(userId), state);
  const systemPrompt = [
    'You are Agent New Code Fix, a conservative patch author for a private production repository.',
    'Only inspect and propose a minimal correction for the single supplied file and exact finding.',
    'Preserve every unrelated line, architecture, UI, data, routes, API contracts, authentication, permissions, messaging, notifications and business logic.',
    'Never edit, propose changes to, or alter calling, voice or video-call functionality. If the issue cannot be safely fixed without touching protected functionality, return shouldFix=false.',
    'Follow SSOT Chain, Cyborg Repo, NoDelete, no-regression and minimal-diff rules.',
    'Do not invent requirements or dependencies. Do not add packages. Do not change environment variables, credentials, production data, database contents or deployment settings.',
    'Return the complete updated file content, not a partial snippet. Keep the same language and file format. If the evidence is a false positive or the safe fix is unclear, return shouldFix=false and explain why.',
    'Return only JSON matching the requested schema. Do not use Markdown fences.',
  ].join(' ');
  const userContent = JSON.stringify({
    task: 'Assess and, only if justified, fix this source finding with the smallest possible change.',
    finding,
    targetFile: { path: file.path, content: file.content },
    repositoryRules: 'NoDelete. No unrelated changes. No calling/voice/video-call edits. Source patch must be testable in a draft PR.',
  });
  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'openai/gpt-oss-120b',
      messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userContent }],
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'agent_code_fix_patch',
          strict: true,
          schema: {
            type: 'object',
            properties: {
              shouldFix: { type: 'boolean' },
              summary: { type: 'string' },
              confidence: { type: 'number' },
              fixedContent: { type: 'string' },
            },
            required: ['shouldFix', 'summary', 'confidence', 'fixedContent'],
            additionalProperties: false,
          },
        },
      },
      max_completion_tokens: 12000,
      temperature: 0.1,
    }),
    signal: AbortSignal.timeout(18000),
  });
  const data = await response.json() as any;
  if (!response.ok) throw new Error('Groq patch generation HTTP ' + response.status + ': ' + String(data?.error?.message || 'Patch model request failed.').slice(0, 180));
  const raw = data?.choices?.[0]?.message?.content;
  if (typeof raw !== 'string' || !raw.trim()) throw new Error('Patch model returned an empty response.');
  let parsed: any;
  try { parsed = JSON.parse(raw); }
  catch {
    const first = raw.indexOf('{');
    const last = raw.lastIndexOf('}');
    if (first < 0 || last <= first) throw new Error('Patch model did not return valid JSON.');
    parsed = JSON.parse(raw.slice(first, last + 1));
  }
  const summary = String(parsed?.summary || '').trim().slice(0, 700);
  const confidence = Math.max(0, Math.min(1, Number(parsed?.confidence) || 0));
  const fixedContent = typeof parsed?.fixedContent === 'string' ? parsed.fixedContent : '';
  const now = Date.now();
  const id = randomBytes(12).toString('hex');
  if (parsed?.shouldFix !== true || !fixedContent || fixedContent === file.content) {
    const meta: PatchProposalMeta = {
      id, path: filePath, line, summary: summary || 'AI review did not find a safe, justified code change.',
      confidence, diffPreview: '', status: 'not-recommended', branch: null, pullRequestUrl: null,
      pullRequestNumber: null, ciStatus: 'not-started', createdAt: now,
    };
    const next = { ...state, lastPatchProposal: meta, updatedAt: now, activity: {
      active: false, line: 'PATCH REVIEW COMPLETE — NO SAFE CHANGE PROPOSED', status: 'complete' as const,
      updatedAt: now, startedAt: state.activity.startedAt, finishedAt: now,
    } };
    await setJson(stateKey(userId), next);
    return next;
  }
  if (Buffer.byteLength(fixedContent, 'utf8') > 55 * 1024) throw new Error('Generated patch exceeds the safe file-size limit.');
  if (/\b(?:ghp|github_pat|gsk|sk_live|sk_test)_[A-Za-z0-9_]{12,}\b/.test(fixedContent) ||
      /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/i.test(fixedContent)) {
    throw new Error('Generated patch contains a credential-like value and was blocked.');
  }
  const meta: PatchProposalMeta = {
    id, path: filePath, line, summary: summary || 'Minimal source correction proposed.',
    confidence, diffPreview: createDiffPreview(file.content, fixedContent),
    status: 'ready', branch: null, pullRequestUrl: null, pullRequestNumber: null,
    ciStatus: 'not-started', createdAt: now,
  };
  const stored: StoredPatchProposal = { ...meta, fixedContent, originalSha256: file.sha256 };
  await setJson(proposalKey(userId), stored);
  const next: CodeFixState = { ...state, lastPatchProposal: meta, updatedAt: now, activity: {
    active: false, line: 'PATCH PROPOSAL READY — OWNER APPROVAL REQUIRED', status: 'complete',
    updatedAt: now, startedAt: state.activity.startedAt, finishedAt: now,
  } };
  await setJson(stateKey(userId), next);
  return next;
}

async function refreshPatchCiStatus(userId: string, state: CodeFixState) {
  const proposal = state.lastPatchProposal;
  if (!proposal?.branch || proposal.status !== 'submitted' || !process.env.CODE_FIX_GITHUB_TOKEN) return state;
  try {
    const query = new URLSearchParams({ branch: proposal.branch, per_page: '5' });
    const data = await githubApiRequest('/repos/' + GITHUB_OWNER + '/' + GITHUB_REPO + '/actions/runs?' + query.toString());
    const runs = Array.isArray(data?.workflow_runs) ? data.workflow_runs : [];
    const run = runs.find((item: any) => String(item?.name || '').includes('Agent Code Fix Verification')) || runs[0];
    if (!run) return state;
    const ciStatus: PatchProposalMeta['ciStatus'] = run.status !== 'completed'
      ? 'running'
      : run.conclusion === 'success' ? 'success' : 'failure';
    if (ciStatus === proposal.ciStatus) return state;
    const nextMeta = { ...proposal, ciStatus };
    const next = { ...state, lastPatchProposal: nextMeta, updatedAt: Date.now() };
    const stored = await getJson<StoredPatchProposal>(proposalKey(userId));
    if (stored) await setJson(proposalKey(userId), { ...stored, ...nextMeta });
    await setJson(stateKey(userId), next);
    return next;
  } catch {
    const nextMeta = { ...proposal, ciStatus: 'unknown' as const };
    const next = { ...state, lastPatchProposal: nextMeta };
    await setJson(stateKey(userId), next);
    return next;
  }
}

async function applyPatchProposal(userId: string, state: CodeFixState) {
  const stored = await getJson<StoredPatchProposal>(proposalKey(userId));
  if (!stored || stored.status !== 'ready') throw new Error('There is no approved-ready patch proposal. Generate a fresh proposal first.');
  if (!process.env.CODE_FIX_GITHUB_TOKEN) throw new Error('GitHub write permission is not configured. Add CODE_FIX_GITHUB_TOKEN to Vercel Production and Preview; do not paste it into chat.');
  if (/(call|voice|video)/i.test(stored.path)) throw new Error('Protected calling, voice and video-call files cannot be changed.');
  const refData = await githubApiRequest('/repos/' + GITHUB_OWNER + '/' + GITHUB_REPO + '/git/ref/heads/' + GITHUB_BASE_BRANCH);
  const baseSha = String(refData?.object?.sha || '');
  if (!baseSha) throw new Error('Could not resolve the repository base branch.');
  const branchName = 'agent/code-fix-' + Date.now() + '-' + randomBytes(3).toString('hex');
  await githubApiRequest('/repos/' + GITHUB_OWNER + '/' + GITHUB_REPO + '/git/refs', 'POST', { ref: 'refs/heads/' + branchName, sha: baseSha });
  const encodedPath = stored.path.split('/').map((part) => encodeURIComponent(part)).join('/');
  try {
    const currentFile = await githubApiRequest('/repos/' + GITHUB_OWNER + '/' + GITHUB_REPO + '/contents/' + encodedPath + '?ref=' + encodeURIComponent(branchName));
    if (currentFile?.encoding !== 'base64' || typeof currentFile?.content !== 'string') throw new Error('GitHub did not return the current file contents in base64.');
    const currentContent = Buffer.from(currentFile.content.replace(/\s/g, ''), 'base64').toString('utf8');
    const currentHash = createHash('sha256').update(currentContent).digest('hex');
    if (currentHash !== stored.originalSha256) throw new Error('Source file changed after the scan. No patch was applied; run a fresh source scan.');
    await githubApiRequest('/repos/' + GITHUB_OWNER + '/' + GITHUB_REPO + '/contents/' + encodedPath, 'PUT', {
      message: 'Agent Code Fix: ' + stored.summary.slice(0, 70),
      content: Buffer.from(stored.fixedContent, 'utf8').toString('base64'),
      sha: currentFile.sha,
      branch: branchName,
    });
    const pull = await githubApiRequest('/repos/' + GITHUB_OWNER + '/' + GITHUB_REPO + '/pulls', 'POST', {
      title: '[Agent Code Fix] ' + stored.summary.slice(0, 180),
      head: branchName,
      base: GITHUB_BASE_BRANCH,
      draft: true,
      body: [
        '## Agent-generated patch proposal', '',
        stored.summary, '',
        'Target file: ' + stored.path + ':' + stored.line,
        'Confidence: ' + Math.round(stored.confidence * 100) + '%', '',
        'This is a draft pull request. GitHub Actions will run the repository verification workflow. Review the diff and all checks before merging.', '',
        'Safety: generated from the embedded source snapshot; calling, voice and video-call files are protected; no production deployment or auto-merge is performed.',
      ].join('\n'),
    });
    const now = Date.now();
    const meta: PatchProposalMeta = {
      id: stored.id, path: stored.path, line: stored.line, summary: stored.summary,
      confidence: stored.confidence, diffPreview: stored.diffPreview, status: 'submitted',
      branch: branchName, pullRequestUrl: String(pull?.html_url || ''),
      pullRequestNumber: Number(pull?.number || 0) || null, ciStatus: 'queued', createdAt: stored.createdAt,
    };
    await setJson(proposalKey(userId), { ...stored, ...meta });
    const next: CodeFixState = { ...state, lastPatchProposal: meta, updatedAt: now, activity: {
      active: false, line: 'DRAFT PULL REQUEST CREATED — CI VERIFICATION STARTED', status: 'complete',
      updatedAt: now, startedAt: state.activity.startedAt, finishedAt: now,
    } };
    await setJson(stateKey(userId), next);
    return next;
  } catch (error) {
    try { await githubApiRequest('/repos/' + GITHUB_OWNER + '/' + GITHUB_REPO + '/git/refs/heads/' + branchName, 'DELETE'); }
    catch { /* leave an empty branch only if GitHub cleanup is unavailable */ }
    throw error;
  }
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
      let state = stored ? { ...stored, activity: stored.activity || idleActivity(), lastPatchProposal: stored.lastPatchProposal || null } : defaultState();
      state = await refreshPatchCiStatus(owner.id, state);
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
    const state = stored ? { ...stored, activity: stored.activity || idleActivity(), lastPatchProposal: stored.lastPatchProposal || null } : defaultState();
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
    if (action === 'propose-fix' || action === 'apply-fix') {
      const lock = await redis(['SET', STATE_PREFIX + 'scan-lock:' + owner.id, '1', 'NX', 'EX', 90]);
      if (lock !== 'OK') return res.status(202).json({ state, activity: state.activity, integrations: integrations(), busy: true });
      try {
        const next = action === 'propose-fix'
          ? await generatePatchProposal(owner.id, state, req.body.path, req.body.line)
          : await applyPatchProposal(owner.id, state);
        res.setHeader('Cache-Control', 'no-store, private');
        return res.status(200).json({ state: next, activity: next.activity, integrations: integrations() });
      } finally {
        try { await redis(['DEL', STATE_PREFIX + 'scan-lock:' + owner.id]); } catch { /* lock expires automatically */ }
      }
    }
    if (action !== 'scan') return res.status(400).json({ error: 'Choose enable, disable, scan, source-scan, propose-fix or apply-fix.' });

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

import { getJson, redis, setJson } from './store.js';
import { isNixoraOwner } from './owner.js';
import { checkBodySize, enforceRateLimit, isPlainObject } from './security.js';

export const config = { maxDuration: 25 };

const STATE_PREFIX = 'nixora:planner-coding-agent:';
const MODEL = 'openai/gpt-oss-120b';

type PlanStatus = 'researching' | 'plan_ready' | 'approved' | 'blocked';
type PlanRecord = {
  id: string;
  idea: string;
  status: PlanStatus;
  plan: string;
  createdAt: number;
  updatedAt: number;
};

type AgentState = {
  active: boolean;
  lastPlanId: string | null;
  plans: PlanRecord[];
  updatedAt: number;
};

function stateKey(userId: string) {
  return STATE_PREFIX + userId;
}

function defaultState(): AgentState {
  return { active: false, lastPlanId: null, plans: [], updatedAt: Date.now() };
}

function integrations() {
  return {
    plannerConfigured: Boolean(process.env.GROQ_API_KEY),
    persistentStorageConfigured: Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN),
    repositoryAccessConfigured: Boolean(process.env.CODE_FIX_GITHUB_TOKEN),
    isolatedRunnerConfigured: Boolean(process.env.CODE_FIX_SANDBOX_URL && process.env.CODE_FIX_SANDBOX_TOKEN),
    codingExecutionReady: false,
    executionReadinessNote: 'Coding execution stays locked until an isolated workspace runner is connected and verified.',
  };
}

function plannerSystemPrompt() {
  return [
    'You are Nixora Planner & Researcher, a senior product strategist, business analyst and software architect.',
    'The owner describes an idea in ordinary language; do not require the owner to write technical prompts.',
    'Understand the product and create a practical, implementation-ready specification.',
    'Research with your own existing knowledge, but do not pretend to have browsed live sources or inspected a repository unless the tools actually did so.',
    'Clearly label assumptions, recommendations and facts. Never fabricate sources, links, statistics or market research.',
    'If essential information is missing, list only blocking questions; otherwise choose reasonable defaults and continue.',
    'Include: product summary, user types, workflows, pages/screens, features by priority, design direction, recommended stack, architecture, data model, API outline, milestones, dependencies, acceptance criteria, test plan, security/privacy, deployment/cost risks and open questions.',
    'Return readable Markdown in the user language. Be concise but sufficiently detailed for a coding agent.',
    'Do not write or claim to execute source code. The coding runner is a separate role and is not configured yet.',
  ].join(' ');
}

async function planWithGroq(idea: string, previous: PlanRecord[]) {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new Error('Planner model is not configured. Add GROQ_API_KEY to the server environment.');
  const context = previous.slice(0, 3).map((item) => ({
    role: 'assistant',
    content: 'Previous plan (' + item.id + '):\n' + item.plan.slice(0, 3000),
  }));
  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      messages: [
        { role: 'system', content: plannerSystemPrompt() },
        ...context,
        { role: 'user', content: 'Create or refine an implementation plan for this idea:\n\n' + idea },
      ],
      max_completion_tokens: 5000,
      temperature: 0.25,
    }),
    signal: AbortSignal.timeout(22000),
  });
  const data = await response.json() as any;
  if (!response.ok) {
    const detail = String(data?.error?.message || 'Planner request failed.').slice(0, 220);
    throw new Error('Planner model HTTP ' + response.status + ': ' + detail);
  }
  const answer = data?.choices?.[0]?.message?.content;
  if (typeof answer !== 'string' || !answer.trim()) throw new Error('Planner returned an empty plan.');
  return answer.trim().slice(0, 24000);
}

async function getState(userId: string): Promise<AgentState> {
  return await getJson<AgentState>(stateKey(userId)) || defaultState();
}

export async function handleAgentCodeFix(owner: any, req: any, res: any) {
  // The legacy route name is retained for backward compatibility with the deployed UI.
  if (!owner?.id || !isNixoraOwner(owner.id)) return res.status(403).json({ error: 'Planner & Coding Agent is available only to the Nixora Owner.' });
  if (owner.accountStatus === 'restricted') return res.status(403).json({ error: 'This account is read-only.' });

  if (req.method === 'GET') {
    if (!await enforceRateLimit(req, res, { scope: 'planner-status', identity: owner.id, keyMode: 'identity', limit: 90, windowSeconds: 60 })) return;
    try {
      const state = await getState(owner.id);
      res.setHeader('Cache-Control', 'no-store, private');
      return res.status(200).json({ state, integrations: integrations() });
    } catch {
      return res.status(503).json({ error: 'Planner state storage is temporarily unavailable.' });
    }
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }
  if (!checkBodySize(req, res, 12000) || !isPlainObject(req.body)) {
    if (!res.headersSent) res.status(400).json({ error: 'Invalid Planner request.' });
    return;
  }
  if (!await enforceRateLimit(req, res, { scope: 'planner-actions', identity: owner.id, keyMode: 'identity', limit: 12, windowSeconds: 300 })) return;

  try {
    const action = String(req.body.action || '');
    const state = await getState(owner.id);

    if (action === 'status') {
      return res.status(200).json({ state, integrations: integrations() });
    }

    if (action === 'enable' || action === 'disable') {
      const next = { ...state, active: action === 'enable', updatedAt: Date.now() };
      await setJson(stateKey(owner.id), next);
      res.setHeader('Cache-Control', 'no-store, private');
      return res.status(200).json({ state: next, integrations: integrations() });
    }

    if (action === 'plan') {
      const idea = String(req.body.idea || '').trim();
      if (idea.length < 8) return res.status(400).json({ error: 'अपना idea थोड़ा विस्तार से बताओ (कम से कम 8 characters)।' });
      if (idea.length > 8000) return res.status(413).json({ error: 'Idea बहुत बड़ा है। इसे 8,000 characters के अंदर रखें।' });
      if (!state.active) return res.status(409).json({ error: 'Planner OFF है। पहले Planner को ON करें।' });

      const placeholderId = 'plan_' + Date.now().toString(36);
      const draft: PlanRecord = {
        id: placeholderId,
        idea,
        status: 'researching',
        plan: '',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      const working = { ...state, lastPlanId: placeholderId, plans: [draft, ...state.plans].slice(0, 12), updatedAt: Date.now() };
      await setJson(stateKey(owner.id), working);

      try {
        const plan = await planWithGroq(idea, state.plans);
        const completed: PlanRecord = { ...draft, status: 'plan_ready', plan, updatedAt: Date.now() };
        const latest = await getState(owner.id);
        const next = { ...latest, lastPlanId: completed.id, plans: [completed, ...latest.plans.filter((item) => item.id !== completed.id)].slice(0, 12), updatedAt: Date.now() };
        await setJson(stateKey(owner.id), next);
        res.setHeader('Cache-Control', 'no-store, private');
        return res.status(200).json({ state: next, plan: completed, integrations: integrations() });
      } catch (error) {
        const failed: PlanRecord = { ...draft, status: 'blocked', plan: error instanceof Error ? error.message : 'Planner failed.', updatedAt: Date.now() };
        const latest = await getState(owner.id);
        const next = { ...latest, plans: [failed, ...latest.plans.filter((item) => item.id !== failed.id)].slice(0, 12), updatedAt: Date.now() };
        await setJson(stateKey(owner.id), next);
        throw error;
      }
    }

    if (action === 'approve') {
      const planId = String(req.body.planId || '').trim();
      const selected = state.plans.find((item) => item.id === planId);
      if (!selected || selected.status !== 'plan_ready') return res.status(404).json({ error: 'Ready plan नहीं मिला। पहले Planner चलाएँ।' });
      // Approval records intent only; no code execution until an isolated runner is configured.
      const approved: PlanRecord = { ...selected, status: 'approved', updatedAt: Date.now() };
      const next = { ...state, plans: state.plans.map((item) => item.id === planId ? approved : item), updatedAt: Date.now() };
      await setJson(stateKey(owner.id), next);
      res.setHeader('Cache-Control', 'no-store, private');
      return res.status(200).json({ state: next, plan: approved, integrations: integrations(), executionQueued: false });
    }

    return res.status(400).json({ error: 'Choose plan, approve, enable or disable.' });
  } catch (error) {
    console.error('Planner & Coding Agent request failed', error);
    return res.status(502).json({ error: error instanceof Error ? error.message : 'Planner is temporarily unavailable.' });
  }
}

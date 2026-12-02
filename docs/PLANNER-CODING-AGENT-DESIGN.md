# Planner & Coding Agent

## Goal

Keep one owner-only chat and add two cooperating agent roles behind it.

- **Planner / Researcher** replaces the former diagnostic-only Code Fix role. It accepts a plain-language product idea, researches the requested domain, inspects the current project when a repository is connected, and returns a structured implementation plan.
- **Coding / Execution Agent** receives an approved plan, breaks it into small tasks, edits only the connected repository workspace, runs allowlisted build/test commands, and returns verifiable results in the same conversation.
- **Chat orchestrator** owns the shared conversation, permissions, approval transitions, and progress events.

## Workflow states

`idea → researching → plan_ready → approved → implementing → testing → completed`

Failure/stop states: `needs_input`, `blocked`, `cancelled`.

A plan is not automatically executable. The owner must approve it before code-writing tasks are dispatched.

## Planner output contract

Every plan should contain:

- summary and assumptions;
- target users and use cases;
- evidence-backed domain findings and source links;
- pages/screens and user journeys;
- feature list grouped by priority;
- proposed stack and architecture;
- data model and API outline;
- milestones and task dependencies;
- acceptance criteria and test plan;
- security, privacy, deployment and cost risks;
- questions that genuinely block progress.

Research must distinguish cited evidence from assumptions and recommendations. No fabricated citations or claims of repository inspection.

## Coding agent safety contract

- Owner-only access; check the authenticated account on every route.
- Never expose provider keys or repository tokens to the browser.
- Use a separate workspace/branch for each task.
- Restrict shell commands to an explicit allowlist; never evaluate user text as shell syntax.
- Enforce path containment and reject writes outside the workspace.
- Redact secrets in logs and model context.
- Apply request size limits, rate limits, task timeouts and output caps.
- Build/test before marking a task complete.
- Report exact files changed, commands executed, exit codes and test results.
- Never claim deployment happened unless a deployment provider confirms it.
- No production deploy or merge without an explicit owner approval.

## Implementation boundary in this repository

The current `Agent New Code Fix` feature checks environment configuration and storage connectivity. It explicitly does not read source files, patch code, run builds or tests. It is therefore being repurposed as the Planner & Coding Agent control surface, not presented as a functioning autonomous code executor until an isolated runner and repository adapter are integrated.

The current Vercel serverless environment is not a durable shell/workspace. Real source editing and command execution require a separate isolated runner service, authenticated using server-only credentials. The API may create plans and tasks first; code execution stays unavailable until that runner reports healthy.

## First implementation milestone

1. Rename the existing Owner-only feature to **Planner & Coding Agent**.
2. Add owner-only plan creation, persistence and plan retrieval endpoints.
3. Render generated plan and approval controls within the existing feature surface.
4. Add a task/runner contract and honest integration readiness status.
5. Integrate an isolated runner in a later milestone; never fake file writes or test execution.

# Claudius — Product Vision

## Mission
Rebuild or augment Claude Code into a workspace-grade AI engineering platform — a cockpit for multi-project, multi-agent, multi-session development.

---

## Strategic Questions

1. **Rebuild or Augment?** — Wrap Claude Code with a layer on top, or build from scratch using the Claude API directly? The feature set below is leaning toward a full platform.
2. **Killer Feature / Wedge** — Workspace session management? Workflow orchestration? The combination of both?
3. **Target Audience** — Power users who already use Claude Code and are hitting its ceiling, or a broader dev audience?

---

## What Claude Code Does Well
- Terminal-native AI coding assistant
- Tool use (file ops, bash, search, agents)
- Context management with auto-compression
- Permission model for safe execution

---

## Problem Space

### Context & Memory
- Auto-compression loses nuance — important details vanish
- Memory system is basic (flat markdown files)
- No structured knowledge graph or project indexing
- No cross-project knowledge — patterns learned in one project can't inform another

### Session Management
- No conversation organization — everything is a flat scroll of interleaved topics
- No active session tracking — can't see what's running, what's waiting, or what's done
- No session summaries — context-swapping means re-reading or re-explaining everything
- Resuming a session is blind with no "here's where we were" snapshot
- No workspace model — multi-boxing across projects requires manually juggling terminal instances
- Crashes destroy session state — hours of context vanish

### Planning & Orchestration
- No persistent task tracking across sessions
- Limited ability to decompose large projects autonomously
- Sub-agents can't share state well
- No way to define multi-step workflows that execute autonomously
- No research tooling integrated into the planning pipeline

### Agent Reasoning & Perspective
- Every agent uses the same default lens — no way to shape *how* an agent reasons about a problem
- No persona system — a security review, UX review, and architecture review all run through the same undifferentiated reasoning
- Multiple perspectives on the same artifact produce better outcomes, but there's no mechanism to orchestrate perspective diversity
- No negotiation between perspectives — when a security agent and a velocity agent disagree, there's no resolution protocol

### Git & Version Control
- No coordination when multiple agents work on the same repo
- No automated PR creation from completed work
- No conflict detection between concurrent agent operations

### Developer Experience
- No GUI/TUI option — pure CLI limits visual tasks
- No diff preview before edits are applied
- Hook system exists but is underdocumented
- Text selection treats word-wrap as line breaks — copying output adds unwanted newlines

### Transparency & Usage
- Token usage is opaque mid-session
- Hard to see what context the model actually has
- No replay or audit log of a session
- No multi-account support for balancing usage across subscriptions

### Extensibility
- No plugin architecture
- MCP is powerful but discovery/setup is rough
- Can't easily add custom tools or workflows

---

## Feature Areas

### A. Workspace & Session Model
**Solves:** Session Management, Developer Experience

A browser-like workspace where every project, agent, and session is a tab. Split views, drag-to-detach into separate windows, collapse all into a single UI or break them out.

**Session State & Badges**
- Each tab maintains its own session state, context, and agent
- Badge indicators at a glance: `●` needs input, `◉` processing, `○` idle, `✕` error, `✓` complete
- Context switching is instant — no re-explanation tax

**Auto-Summaries (Haiku Sidecar)**
- Cheap haiku calls auto-summarize at checkpoints: task completion, user prompt, error, idle timeout
- Consistent "Done | Decided | Next" format — three beats, always scannable
- Summary updates on every checkpoint event, stored as session metadata
- When you tab over, you read three lines instead of scrolling 200 exchanges

**Crash Resilience**
- Full conversation state persisted to disk continuously, not on clean exit
- Auto-recovery on restart: detect orphaned sessions, offer to resume
- Persistence includes: conversation history, file context, tool state, account assignment, last summary, badge status

**Conversation Threading**
- Topic segmentation within a session — one session touching 3 topics should be navigable, not buried in scroll

```
Workspace Tabs
┌─────────────────────────────────────────┐
│ claudius          ● needs input         │
│ web-portal/core   ◉ processing...       │
│ web-portal/docs   ○ idle                │
│ hotfix/auth       ✕ error               │
│ web-portal/specs  ✓ task complete        │
└─────────────────────────────────────────┘
```

```
Session Resume Panel (on tab switch)

Session: web-portal/core
Status:  ● needs input
─────────────────────────────────
Done:    Implemented SSE streaming for agent responses
Decided: Using EventSource over WebSocket, append-only memory
Next:    Waiting on approval for error retry strategy
─────────────────────────────────
[Enter to resume | d for full detail]
```

```
Crash Recovery

Claudius recovered 4 sessions from unexpected shutdown:

  claudius          ● needs input    last active 2m ago
  web-portal/core   ◉ was processing last active 2m ago
  web-portal/docs   ○ idle           last active 15m ago
  hotfix/auth       ✓ completed      last active 8m ago

[a] Resume all  [s] Select  [x] Discard
```

---

### B. Workflow Orchestration Engine
**Solves:** Planning & Orchestration

Large multi-step workflows that execute autonomously. Brainstorm conversations produce artifacts (specs, designs, task breakdowns) that become structured pipeline inputs — not throwaway chat.

**Workflow DAG**
- Tasks have dependencies, inputs/outputs, agent assignments, and gate types
- Gate types: auto (agent decides and proceeds), review (pause for human approval), manual (human does the work)
- Artifacts flow downstream — output of "design API schema" feeds into "implement endpoints" automatically
- Agents assigned per node — different models for different tasks based on complexity

**Execution Control**
- Workflow-level dashboard: see the full DAG, what's done, what's running, what's blocked, what needs you
- Decision logging: every auto-gate decision is recorded with reasoning for audit
- Pause/resume/rewind: stop a workflow, adjust the plan, re-run from a checkpoint
- Template workflows: save and reuse patterns like "new feature end-to-end" or "bug triage and fix"

**Error Recovery**
- Node failure handling: retry with backoff, try alternate approach, fallback to simpler model, or escalate to human
- Automatic rollback — if a downstream node fails because of bad upstream output, rewind and retry
- Unhappy path branching — workflows model failure scenarios, not just the golden path
- Dead letter queue for persistently failing nodes — park them, keep the rest moving

```
Workflow Orchestration DAG

Workflow: new-feature/user-notifications
Status:  3/7 complete | 1 running | 1 awaiting review
═══════════════════════════════════════════════════════

[✓] Brainstorm & Requirements ──→ [✓] Design ──→ [✓] Task Breakdown
                                                        │
                    ┌───────────────────────────────────┘
                    ▼
              [◉ running] Implement API        [○ pending] Write Tests
              agent: opus | web-portal/core     agent: haiku
              artifacts: schema.ts, routes.ts        │
                    │                                 │
                    ▼                                 │
              [● review] Approve API design     ◄────┘
              gate: human review
              ⚠ YOUR INPUT NEEDED
                    │
                    ▼
              [○ pending] Build UI components
              agent: sonnet
                    │
                    ▼
              [○ pending] Integration & Deploy
              gate: human review

[r] Resume  [p] Pause  [v] View artifact  [e] Edit plan
```

---

### C. Research Engine
**Solves:** Planning & Orchestration

Deep research as a first-class workflow node, not a side conversation you have to manually summarize and paste elsewhere.

- Research phases: scout (broad discovery) → dive (deep investigation) → synthesize (distill into actionable artifacts)
- Research outputs become workflow artifacts — synthesis feeds directly into design or implementation nodes downstream
- Multi-source aggregation: web, local docs, codebase grep, MCP data sources, PDFs, existing project memory
- Research sessions are persistent and resumable
- Citation tracking: know where every finding came from, link back to sources
- Research can trigger workflow branches — "we found two viable approaches" spawns a comparison node or a human gate to pick one

```
Research Node Detail

Workflow: new-feature/user-notifications
Node:    Research — Push Notification Providers
Status:  ◉ synthesizing
─────────────────────────────────────────────────

Phase: scout ✓ → dive ✓ → synthesize ◉

Sources Found: 14
  web:        6  (FCM docs, APNs guide, comparison articles)
  codebase:   3  (existing notification utils, config patterns)
  project-mem: 2  (web-portal decisions on real-time comms)
  docs:       3  (architecture.md, sse-protocol.md, ADR-007)

Findings:
  ✓ FCM supports web + mobile, free tier sufficient
  ✓ Existing SSE infra can be reused for web fallback
  ✓ A sibling project decided against WebSocket (ADR-007) — aligns
  ● Synthesizing recommendation doc...

Output artifact: research/push-providers-synthesis.md
  → feeds into: [Design] Notification Architecture

[s] View synthesis  [f] View full findings  [c] Citations
```

---

### D. Quality Gates & Review Agents
**Solves:** Planning & Orchestration, Developer Experience

Specialized review agents that run automatically at two mandatory checkpoints:
- **Spec Review Gate** (pre-build): runs during spec review — catches architectural flaws, security design issues, compliance gaps, and UX problems before code is written. Cheaper to fix a spec than refactor an implementation.
- **PR Gate** (pre-merge): runs when a workflow produces a PR — full code review, OWASP scan, compliance check, UX verification against the approved design. Catches implementation drift.

**Review Types**
- **Code Review**: style, patterns, complexity, duplication, naming
- **Security Review (OWASP)**: injection, XSS, auth flaws, sensitive data exposure, CSRF, dependency vulnerabilities
- **Compliance Review**: license compatibility, data handling policies, regulatory requirements (GDPR, SOC2, HIPAA) — configurable per project
- **UX Review**: accessibility, consistency with design system, interaction patterns, responsive behavior

**Report Structure**
- Severity levels: blocker (halts workflow), warning (flags for human), suggestion (logged)
- Review configs are per-project — a prototype doesn't need SOC2, a healthcare app does
- Both gates produce the same structured format — consistency between "what we planned" and "what we built"

```
Review Gate Report

Workflow: new-feature/user-notifications
Gate:    Post-Implementation Review
═══════════════════════════════════════════════════

Code Review                              ✓ passed
  3 suggestions (naming, extract method)

Security Review (OWASP)                  ⚠ 1 warning
  ⚠ MEDIUM: user input in notification payload not sanitized
    → src/notifications/builder.ts:47
    recommendation: apply DOMPurify before render

Compliance Review                        ✓ passed
  GDPR: notification preferences stored with consent ✓
  Data retention: auto-expire after 30 days ✓

UX Review                                ✕ 1 blocker
  ✕ BLOCKER: toast notification has no dismiss action
    → src/components/NotificationToast.vue
    a11y: violates WCAG 2.1 SC 1.4.13 (content on hover)
  ⚠ WARNING: no reduced-motion fallback for slide-in animation

Overall: BLOCKED — 1 blocker must be resolved
[f] Full reports  [d] Fix blocker  [o] Override (requires reason)
```

---

### E. Persona Gates & Multi-Model Strategy
**Solves:** Agent Reasoning & Perspective, Transparency & Usage

The lens through which an agent reasons matters as much as which model runs. A persona gate defines *how* an agent thinks — its priorities, expertise, biases, and review criteria. Multiple perspectives on the same artifact drive better outcomes.

**Persona System**
- Personas are composable reasoning lenses: security reviewer, UX designer, architect, performance engineer, compliance officer, devil's advocate
- Each persona carries: expertise domain, priority hierarchy, what it looks for, what it flags, what it ignores
- Personas can be stacked — "review this as a security engineer who also cares about DX"
- User-defined personas alongside built-in defaults — teams can encode their own review culture
- A sibling project's character bible pattern (personality + voice + expertise + constraints) is the reference architecture

**Perspective Orchestration**
- Workflow nodes can require multiple persona passes — "run this design through security, UX, and architecture lenses before proceeding"
- Perspective negotiation: when personas disagree, surface the conflict with both arguments and let the human (or a designated arbitrator persona) decide
- Consensus gates: a node can require N-of-M personas to approve before proceeding
- Dissent logging: minority opinions are preserved, not discarded — "security flagged this but was overruled because X"

**Model Routing**
- Model selection is independent of persona — a security review can run on haiku for quick passes or opus for deep analysis
- Automatic model selection: haiku for boilerplate/summarization, sonnet for standard implementation, opus for architecture/complex reasoning
- Per-node model override in workflow DAGs
- Cost-aware routing: if a cheaper model handles it well, use it — save the big guns for decisions that matter

```
Persona Gate in Workflow

Workflow: new-feature/payment-processing
Node:    Design Review (multi-perspective)
═══════════════════════════════════════════════════

Personas assigned: 3 of 3 complete

  Security Engineer        ✕ OBJECTION
    "Payment tokens stored in localStorage — must use
     httpOnly cookies or server-side session"

  UX Designer              ✓ APPROVED
    "Checkout flow is clean, 3-step progressive
     disclosure matches our design system"

  System Architect         ✓ APPROVED with NOTE
    "Schema is solid but recommend extracting payment
     provider interface for future multi-gateway support"

Consensus: 2/3 approve, 1 objection (security)
Status:   BLOCKED — security objection must be resolved

[r] Resolve objection  [o] Override (requires reason)  [d] Detail
```

---

### F. Context, Memory & Knowledge
**Solves:** Context & Memory

- Structured knowledge graph replacing flat markdown memory files
- Project indexing: file relationships, dependency maps, entry points, test coverage
- Cross-project knowledge layer — patterns learned in one project available to others (opt-in per project)
- Global conventions vs project-specific conventions, clearly separated
- **Project Onboarding**: first-time repo experience auto-indexes the codebase, detects language/framework/conventions, suggests initial config. Zero-to-productive in minutes.
- Re-index on demand when project structure changes significantly

---

### G. Usage & Account Management
**Solves:** Transparency & Usage

- Multi-account support: account profiles (e.g., "personal", "work", "client-x") assigned per session or per project
- Per-session, per-project, per-account token spend tracking
- Usage alerts and thresholds — "personal is at 80%, consider shifting load"
- Historical usage trends: daily/weekly burn rate, per-project cost attribution
- **Report Card / Weekly Retrospective**: auto-generated summary of accomplishments across all projects, sessions, and agents over a time period
- Covers: features shipped, bugs fixed, decisions made, specs completed, blockers hit, cost per project
- Filterable by project, agent, time range
- Surfaces patterns: "you spent 60% on web-portal this week, 30% on claudius, 10% on hotfixes"

```
Account Dashboard

Account Dashboard
──────────────────────────────────
personal    ██████████░░  78%   3 sessions
work        ███░░░░░░░░░  22%   1 session
client-abc  ░░░░░░░░░░░░   0%   0 sessions

Session: claudius         personal   $2.40 today
Session: web-portal/core  work       $1.80 today
Session: web-portal/docs  personal   $3.10 today
Session: hotfix/auth      personal   $0.60 today

⚠ personal approaching limit — reassign sessions?
```

```
Weekly Report Card

Weekly Report Card — Feb 24 - Mar 5
════════════════════════════════════════
Projects Active:  3
Sessions Run:     14
Tasks Completed:  9
Decisions Made:   12
Token Spend:      $47.20

web-portal                      58%
  ✓ SSE streaming impl
  ✓ Agent memory persistence
  ✓ Agent character bible v2
  ◆ Decided: EventSource over WebSocket
  ◆ Decided: append-only memory model

claudius                        30%
  ✓ Project kickoff & brainstorm
  ✓ CLAUDE.md established
  ◆ Decided: TUI workspace model

hotfix/auth                     12%
  ✓ Token refresh race condition fix

Top Blocker: waiting on design review for the agent memory schema
```

---

### H. External Integrations & Notifications
**Solves:** Session Management

- Push notifications outside Claudius — Slack, Discord, phone, email when a workflow gate needs attention or a session errors out
- Not always staring at the cockpit — important events should reach you wherever you are
- Webhook support for CI/CD integration — trigger workflows from external events, report results back

---

### I. Git & VCS Orchestration
**Solves:** Git & Version Control

- Multi-agent branch management — Claudius coordinates branching, merging, and conflict resolution when multiple agents work on the same repo
- Automated PR creation from workflow completion — packages changes with summary, decisions log, and test results
- Worktree-aware: agents work in isolated worktrees by default, merge choreography at the orchestration layer
- Conflict detection before it happens — if two running nodes will touch the same files, flag it early or serialize them

---

### J. Extensibility & Plugins
**Solves:** Extensibility

- Plugin architecture for custom tools, review agents, workflow node types
- Improved MCP discovery and setup
- User-defined workflow templates and custom gate types

---

## Guiding Stars

_Architectural properties we actively preserve, even if we never ship them as features._

- **Web Portability** (ADR-009): The UI and backend must remain deployable as a browser-accessible web app. We don't commit to a timeline, but we never close the door. Core stays Tauri-free, IPC stays thin, plugins stay at the edges.

---

## Phasing

### Phase 1 — MVP
_To be defined. Likely: workspace/session model, crash persistence, haiku summaries, basic usage tracking._

### Phase 2 — Orchestration
_To be defined. Likely: workflow engine, research nodes, quality gates, multi-model routing._

### Phase 3 — Platform
_To be defined. Likely: plugin system, external integrations, cross-project knowledge, report cards._

---

## Status
- Phase: Brainstorming & Research

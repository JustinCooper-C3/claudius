# Multi-Agent Orchestration & Coordination Topology

**Research Date:** 2026-03-06
**Topic Cluster:** Multi-Agent Orchestration & Coordination Topology
**Goals:** G1 (Map competitive landscape), G2 (Extract architecture patterns), G3 (Find open source repos), G4 (Identify strategies/secret sauce), G5 (Find gaps Claudius can own)

---

## Summary

The multi-agent coding landscape underwent a phase transition in late 2025 through early 2026. Every major tool shipped some form of parallel agent execution, but the field is learning a painful lesson: throwing more agents at a problem without coordination topology makes things 17x worse, not better. The winners are those who solved the orchestration problem — workspace isolation (git worktrees), task decomposition, error feedback loops, and human-in-the-loop escalation.

The competitive field splits into four tiers: (1) closed commercial platforms (Devin 2.0, Factory.ai) with deep integration but opaque internals, (2) open-source orchestration frameworks (ComposioHQ Agent Orchestrator, CCPM, Claude Code Agent Farm) that wrap existing CLI agents, (3) desktop IDEs for agent management (Superset, Warp), and (4) theoretical/research contributions on coordination topology. Claudius has a clear opening in the gap between raw CLI agent power and intelligent coordination — no tool today combines spec-driven task decomposition, topology-aware agent dispatch, and closed-loop error suppression in a single system.

---

## Source Analysis

### Finding 1: The 17x Error Trap — Why "Bag of Agents" Architectures Fail

**Source:** Towards Data Science — "Why Your Multi-Agent System Is Failing"

**Key findings:**
- Unstructured multi-agent systems experience **17x higher failure rates** compared to properly architected systems
- The "bag of agents" anti-pattern: accumulating agents without deliberate structural organization causes exponential error propagation
- The critical insight: **"The secret to building robust, performant systems is the Topology of Coordination and not simply adding more agents to the task"**
- The article identifies **10 fundamental archetypes** that most complex multi-agent systems can decompose into
- Effective architectures use **functional planes** organizing agents hierarchically
- **Closed-loop systems** actively suppress error amplification rather than allowing cascade

**Assessment:** High-value theoretical foundation. The 17x metric is striking and provides a quantitative basis for why naive parallelism fails. The 10 archetypes framework is directly actionable for Claudius architecture design. The emphasis on topology over quantity aligns with Claudius's spec-driven approach — specs naturally create coordination topology.

---

### Finding 2: Feb 2026 Multi-Agent Convergence — Every Major Tool Shipped Parallel Agents

**Source:** Tembo.io — Coding CLI Tools Comparison

**Key findings:**
- **Warp** runs multiple agents simultaneously (its own SOTA agent plus Claude Code, Codex, Gemini CLI) in the same interface
- **Factory.ai Droid** uses domain-specific agents (Code Droid, Knowledge Droid, Reliability Droid, Product Droid) — cheaper models outperform expensive ones through specialization
- **Kilo** offers Orchestrator mode with a Memory Bank for architectural decision persistence, supports 500+ models across 60+ providers
- **OpenCode** supports multi-session parallel agents on the same project with session sharing via links
- **Goose** supports multiple model configurations simultaneously
- **Droid** achieved top score on Terminal-Bench at 58.75%
- Human-in-the-loop approval remains standard across all tools

**Assessment:** The market has converged on parallel execution as table stakes. The differentiation is moving to *how* agents coordinate, not *whether* they can run in parallel. Factory.ai's insight about domain-specific specialization enabling cheaper models to beat expensive generalists is a key strategic finding. Kilo's Memory Bank concept directly addresses context persistence problems.

---

### Finding 3: Devin 2.0 — Interactive Planning and Multi-Agent Dispatch

**Source:** Cognition.ai blog

**Key findings:**
- Users can "spin up multiple parallel Devins, each equipped with its own interactive, cloud-based IDE"
- Planning is front-loaded: the agent "proactively researches your codebase and develops a detailed plan" before execution — users can modify the plan
- **Devin Search** is an agentic tool for codebase exploration with a "Deep Mode" for complex queries
- **Devin Wiki** automatically indexes repositories every few hours, creating architecture diagrams and documentation
- The collaboration model: "Devin actively brings you in as needed, ensuring you're always informed and in control"
- **No performance benchmarks, latency metrics, or technical architecture details** were published

**Assessment:** Devin 2.0's strongest move is making planning interactive and visible. The plan-modify-execute loop is their secret sauce — it addresses the delegation trust problem identified in the Anthropic report (engineers can only "fully delegate" 0-20% of tasks). The auto-wiki feature is interesting but secondary. The absence of published benchmarks is notable — either they don't want scrutiny or the numbers aren't differentiating.

---

### Finding 4: Claude Code Agent Farm — 20+ Parallel Agents with Tmux Orchestration

**Source:** GitHub — Dicklesworthstone/claude_code_agent_farm

**Key findings:**
- Launches 20-50 Claude Code agents simultaneously via tmux terminal multiplexing
- **Three workflow patterns:**
  1. Bug Fixing: agents randomly select chunks from compiled problems (linters/type-checkers)
  2. Best Practices: agents work through improvement guides with progress tracking
  3. **Cooperating Agents (advanced):** file-based coordination protocol with `/coordination/` directory
- Coordination uses `active_work_registry.json`, agent lock files, completed work log, and planned work queue
- Lock-based conflict prevention with unique agent identities and 2-hour stale lock cleanup
- **Prompt-driven coordination:** the entire coordination protocol is implemented through LLM prompts, not hardcoded logic
- Supports 34 technology stacks with JSON-based configuration
- Adaptive auto-recovery: restart on task completion, idle timeout, context limit, or error
- Two-script architecture separating orchestration from monitoring

**Assessment:** This is the most technically ambitious open-source multi-agent system in the survey. The prompt-driven coordination approach is a bold bet — relying on the LLM to maintain system invariants through prompts rather than code. The file-based coordination protocol is simple but effective and avoids IPC complexity. The 34-stack support shows maturity. Key limitation: it's Claude Code-only and lacks intelligent task decomposition — agents grab random work rather than receiving topology-aware assignments.

---

### Finding 5: ComposioHQ Agent Orchestrator — Open Source Parallel Agent Fleet Management

**Source:** GitHub — ComposioHQ/agent-orchestrator

**Key findings:**
- **Plugin-based architecture** with 8 swappable abstraction layers (Runtime, Agent, Workspace, Tracker, SCM, Notifier, Terminal, Lifecycle)
- Default runtime is tmux; also supports Docker, Kubernetes, process
- **Agent-agnostic:** supports Claude Code, Codex, Aider, OpenCode
- Each agent gets a dedicated git worktree with isolated feature branches
- **Autonomous feedback loop:** CI fails → agent gets logs and fixes; reviewer requests changes → agent addresses; tests pass → notification for human merge
- Spawn-and-supervise model: `ao spawn <project> <issue>` triggers full lifecycle
- **Declarative reaction configuration** (YAML) for CI failures, review requests
- Escalation policies (e.g., "notify human after 30 minutes stuck")
- 3,288+ test cases, 61 merged PRs
- TypeScript monorepo with pnpm

**Assessment:** This is the strongest open-source orchestration framework in the survey. The plugin architecture is well-designed — swappable runtimes, agents, and trackers give it maximum flexibility. The autonomous feedback loop (CI failure → agent fix → re-run) is the closest thing to a closed-loop error suppression system in the open-source space. The YAML-based reaction configuration is a clean abstraction. The main gap: no intelligent task decomposition or spec-driven planning — it dispatches issues as-is.

---

### Finding 6: Roo Code — Multi-Agent Role-Based Execution

**Source:** Qodo.ai — Roo Code vs Cline comparison

**Key findings:**
- Development organized through **dedicated operational modes:** Architect, Code, Debug, Ask, Custom
- Each mode activates specific capabilities within VS Code
- **Architect Mode:** planning, folder structure, dependencies, implementation sequencing
- **Code Mode:** targeted diffs across modules (avoids full-file rewrites)
- **Debug Mode:** terminal execution, log inspection, test reruns
- **Custom Mode:** lock approved tools, models, guardrails for repeatable tasks
- Unlike Cline's Plan-then-Act sequential approval, Roo emphasizes **continuous execution** with less interruption
- Uses explicit context-selection (`@file`, `@dir`) rather than automatic repo indexing

**Assessment:** Roo Code's mode-based architecture is a lightweight but effective form of agent specialization without true multi-agent orchestration. It's a single agent switching roles, not multiple agents coordinating. The Custom Mode concept — locking tools, models, and guardrails for specific task types — is clever and underexplored by competitors. The explicit context-selection approach trades automation for predictability. This is role-based execution, not multi-agent orchestration, but the mode abstraction is worth studying.

---

### Finding 7: Anthropic 2026 Agentic Coding Trends Report

**Source:** Anthropic (official PDF report)

**Key findings:**
- **Trend 2: "Single agents evolve into coordinated teams"** — organizations need new skills in task decomposition, agent specialization, and coordination protocols
- Multi-agent needs: development environments showing status of multiple concurrent sessions, version control workflows handling simultaneous agent contributions
- **Trend 3: Long-running agents build complete systems** — task horizons expand from minutes to days/weeks with periodic human checkpoints
- Rakuten case: Claude Code finished a complex implementation in vLLM (12.5M lines) in 7 hours of autonomous work, achieving 99.9% numerical accuracy
- **Trend 4: Human oversight scales through intelligent collaboration** — agents learn when to ask for help, humans review only what matters
- The "collaboration paradox": engineers use AI in ~60% of work but can fully delegate only 0-20% of tasks
- **Trend 6: Three multipliers drive acceleration** — agent capabilities, orchestration improvements, and human experience compound for step-function gains
- 27% of AI-assisted work consists of tasks that wouldn't have been done otherwise
- Fountain achieved 50% faster screening, 40% quicker onboarding using hierarchical multi-agent orchestration with Claude
- **Security as dual-use concern**: agentic coding helps attackers and defenders equally

**Assessment:** This is the canonical industry report from the model provider itself. The most actionable insight is the "collaboration paradox" — 60% AI involvement but only 0-20% full delegation. This frames the entire orchestration problem: the gap between "AI helps" and "AI handles it" is where coordination topology lives. The three-multiplier model (agent capability * orchestration * human experience) is the right mental model. Anthropic is explicitly telling the market that orchestration is a distinct competitive dimension.

---

### Finding 8: OpenHands — Composable SDK with Hierarchical Agent Delegation

**Source:** GitHub — All-Hands-AI/OpenHands

**Key findings:**
- Composable Python library: "Define agents in code, then run them locally, or scale to 1000s of agents in the cloud"
- References a "Theory-of-Mind module" for hierarchical coordination (details in separate benchmarks repo)
- Multiple deployment models: SDK, CLI, local GUI, cloud, enterprise Kubernetes
- **SWE-Bench score: 77.6** — competitive benchmark performance
- Multi-LLM support (Claude, GPT, others)
- REST API exposure for programmatic and UI access
- MIT-licensed core, enterprise features require separate licensing

**Assessment:** OpenHands is the strongest pure-SDK play in the space. The "define agents in code" philosophy makes it the most composable option for building custom orchestration. The SWE-Bench 77.6 score demonstrates agent quality. The Theory-of-Mind module is intriguing but underdocumented. The gap: it's a building block, not a complete orchestration solution — you need to bring your own coordination topology.

---

### Finding 9: Factory.ai Droids — Agent-Native SDLC Coverage

**Source:** Factory.ai website

**Key findings:**
- Domain-specific Droids: Code Droid, Knowledge Droid, Reliability Droid, Product Droid
- Integration across 5 surfaces: IDE/Terminal, Web Browser, CLI, Slack/Teams, Project Management (Linear/Jira)
- "Interface and vendor agnostic" — works across model providers
- Enterprise scale: EY deployment with 5,000+ engineers globally
- Droids handle "complete tasks like refactors, incident response, and migrations" maintaining context across interconnected codebases
- **Top score on Terminal-Bench at 58.75%** (from Finding 2)

**Assessment:** Factory.ai's key insight is domain specialization per Droid type. By optimizing each Droid for its lifecycle stage (code vs. knowledge vs. reliability vs. product), they can use cheaper models that outperform expensive generalist models. The 5-surface integration strategy means they're embedded in every developer touchpoint. The weakness: it's fully closed-source and commercial, and the marketing-heavy documentation reveals little about actual coordination mechanics. The Terminal-Bench score, while leading, suggests the field is still early (58.75% is not dominant).

---

### Finding 10: Ralph TUI — Autonomous Agent Loop Orchestrator

**Source:** GitHub search results (original repo URL 404, found community implementations)

**Key findings:**
- The "Ralph Wiggum technique" is a community pattern for autonomous AI agent orchestration
- Multiple implementations exist: mikeyobrien/ralph-orchestrator (Rust, 2.1k stars), zomars/ralph (backlog-driven SDLC), jscraik/ralph-gold (deterministic loop in Python)
- Core pattern: iterative loop running fresh CLI-agent sessions with clean context per iteration
- Agents handle development tasks with fresh context in each cycle
- Leverages Claude Code, Codex, Copilot as underlying agents

**Assessment:** Ralph represents a grassroots community pattern rather than a single project. The key insight is the "fresh context per iteration" approach — instead of fighting context window limits, each agent session starts clean and picks up from persistent state (files, git). This is philosophically opposite to long-context approaches and may be more robust for long-running tasks. The pattern's popularity (multiple independent implementations) suggests it solves a real pain point. **Negative finding:** the original source URL is dead, suggesting rapid churn in this space — tools appear and disappear quickly.

---

### Finding 11: Superset — Multi-Agent Orchestration IDE

**Source:** GitHub — superset-sh/superset (5.2k stars)

**Key findings:**
- Electron desktop app: "a turbocharged terminal" for running any CLI coding agents
- Runs 10+ coding agents simultaneously with git worktree isolation per task
- **Universal CLI agent support:** Claude Code, Codex, Cursor Agent, Gemini CLI, GitHub Copilot, OpenCode — "If it runs in a terminal, it runs on Superset"
- Built-in diff viewer for inspecting and editing agent changes
- Agent status monitoring with notifications when changes are ready
- `.superset/config.json` for workspace configuration with setup/teardown scripts
- Tech stack: Electron, React, TailwindCSS, Bun, tRPC, Drizzle ORM, Turborepo
- **macOS only** (Windows/Linux untested)
- 5.2k GitHub stars

**Assessment:** Superset occupies the "visual orchestration layer" niche — it doesn't improve the agents themselves but provides a desktop GUI for managing multiple agent sessions. The universal CLI agent support is its moat — it's agent-agnostic by design. The git worktree isolation per task is the de facto standard pattern. Key limitation: macOS only, which cuts out a significant portion of the developer market. The diff viewer and notification system address real UX problems but don't solve coordination topology.

---

### Finding 12: CCPM — Claude Code Project Management via GitHub Issues + Worktrees

**Source:** GitHub — automazeio/ccpm (7.6k stars)

**Key findings:**
- **Spec-driven decomposition:** PRD → Epic → Task → GitHub Issue → Code Commit (full traceability)
- Five-phase workflow: Brainstorm → Document → Plan → Decompose → Execute
- **Parallel execution model:** issues decompose into 4-5 independent work streams (database, API, UI, tests, docs)
- Git worktree isolation per epic; tasks execute in isolated branches
- GitHub Issues as the coordination layer; comments as audit trail
- Context isolation: each agent reads from `.claude/context/`; task instructions in markdown files
- `/pm:next` command returns next high-priority issue with full epic context
- **Reported results:** 89% less context-switching, 5-8 parallel tasks (vs 1 previously), 75% reduction in bug rates, up to 3x faster delivery
- Shell-based implementation (7.6k stars — most popular tool in this survey)

**Assessment:** CCPM is the closest existing tool to what Claudius aims to be. The spec-driven decomposition (PRD → Epic → Task) mirrors Claudius's own spec workflow. The GitHub Issues coordination layer is pragmatic but creates vendor lock-in. The reported metrics (89% less context-switching, 75% fewer bugs) are impressive if accurate. Key insight: CCPM proves that spec-driven task decomposition is the right abstraction for multi-agent coordination. Key limitation: it's a shell script collection, not a composable framework — hard to extend or customize. Also, it's Claude Code-specific.

---

## Comparison Table

| Tool | Type | Agent Support | Parallelism | Coordination | Task Decomposition | Open Source | Stars |
|------|------|--------------|-------------|--------------|-------------------|-------------|-------|
| Claude Code Agent Farm | Framework | Claude Code only | 20-50 agents | File-based locks + prompts | Random/manual | Yes | - |
| ComposioHQ Orchestrator | Framework | Claude, Codex, Aider, OpenCode | Plugin-based | Worktrees + CI feedback loop | Issue-level | Yes | - |
| CCPM | Workflow | Claude Code only | 5-8 parallel | GitHub Issues + worktrees | PRD → Epic → Task | Yes | 7.6k |
| Superset | IDE | Any CLI agent | 10+ agents | Worktrees + notifications | None (manual) | Yes | 5.2k |
| OpenHands | SDK | Multi-LLM | SDK-defined | Theory-of-Mind (undocumented) | SDK-defined | Yes (MIT) | - |
| Devin 2.0 | Platform | Proprietary | Multiple Devins | Cloud IDE per agent | Interactive planning | No | N/A |
| Factory.ai | Platform | Multi-model | Domain Droids | Lifecycle integration | SDLC-stage Droids | No | N/A |
| Roo Code | Extension | Multi-model | Single agent, multi-mode | Mode switching | Architect mode | Yes | - |
| Warp | Terminal | Claude, Codex, Gemini | Multi-agent in one interface | Shared interface | None | No | N/A |
| Ralph (pattern) | Pattern | Any CLI agent | Fresh sessions per loop | File/git state | External (PRDs) | Yes | 2.1k |

---

## Patterns

### Pattern 1: Git Worktrees as the Universal Isolation Primitive
Every tool that supports true parallel agent execution uses git worktrees for workspace isolation. This has become the de facto standard. Worktrees provide branch-level isolation without full repository cloning, enabling 5-50 agents to work on the same codebase simultaneously without merge conflicts.

**Seen in:** ComposioHQ Orchestrator, CCPM, Superset, Claude Code Agent Farm

### Pattern 2: Spec-Driven Task Decomposition Beats Random Assignment
Tools that decompose work through specifications (CCPM's PRD → Epic → Task pipeline) report significantly better outcomes than tools where agents grab random work from a queue (Agent Farm's bug-fixing mode). The spec creates a natural coordination topology — agents know what they own and what boundaries exist.

**Seen in:** CCPM, Devin 2.0 (interactive planning), Factory.ai (Droid specialization)

### Pattern 3: Closed-Loop Error Suppression
The most effective multi-agent systems implement feedback loops where failures feed back into agent behavior: CI fails → agent gets logs → agent fixes → re-run. Open-loop systems (fire-and-forget) accumulate the 17x error rate from Finding 1.

**Seen in:** ComposioHQ Orchestrator (CI feedback), Anthropic report (Trend 4: intelligent collaboration)

### Pattern 4: Domain Specialization Over Generalist Agents
Factory.ai demonstrated that domain-specific agents (Code Droid, Reliability Droid) using cheaper models outperform expensive generalist models. Roo Code's mode system is a lightweight version of the same insight. Specialization reduces context noise and allows model-appropriate selection per task type.

**Seen in:** Factory.ai, Roo Code, CCPM (stream specialization: DB, API, UI, tests)

### Pattern 5: Fresh Context Per Iteration (The Ralph Pattern)
Instead of fighting context window limits, start each agent session with clean context and rely on persistent state (files, git, specs) to maintain continuity. This trades context-window efficiency for reliability and prevents context degradation over long-running tasks.

**Seen in:** Ralph pattern, Claude Code Agent Farm (auto-restart on context limits), CCPM (task-file context)

### Pattern 6: Human-in-the-Loop at Decision Points, Not Every Step
The Anthropic report's "collaboration paradox" (60% AI use, 0-20% full delegation) means the winning pattern is strategic human checkpoints — plan review, merge approval, architectural decisions — not step-by-step approval (Cline's approach). Devin 2.0's interactive planning and ComposioHQ's escalation policies implement this pattern.

**Seen in:** Devin 2.0, ComposioHQ Orchestrator, Anthropic report (Trend 4)

### Pattern 7: Prompt-Driven Coordination (Emerging, Risky)
Claude Code Agent Farm implements its coordination protocol entirely through LLM prompts — the agents read coordination files and maintain invariants through prompt engineering rather than hardcoded logic. This is maximally flexible but relies on model reliability for system correctness.

**Seen in:** Claude Code Agent Farm (cooperating agents mode)

---

## Recommendations

### R1: Build Topology-Aware Agent Dispatch as Core Differentiator
**Supports:** G2, G4, G5 | **Cites:** Findings 1, 7

No existing tool combines spec-driven task decomposition with topology-aware agent dispatch. Claudius already has spec-driven development (requirements → design → tasks). The next step is mapping task dependency graphs from specs and dispatching agents along optimal coordination topologies — using the 10 archetypes from Finding 1 as a framework. This directly addresses the 17x error trap and fills the gap between CCPM's manual decomposition and Agent Farm's random assignment.

### R2: Implement Closed-Loop Error Suppression
**Supports:** G2, G4, G5 | **Cites:** Findings 1, 5, 7

The 17x error amplification in bag-of-agents systems is the single biggest failure mode in the space. Claudius should implement multi-level feedback loops: (1) CI failure → agent retry with logs, (2) type-check/lint failure → immediate correction, (3) cross-agent conflict detection → coordination protocol activation. ComposioHQ's YAML-based reaction configuration is a clean model to study. Anthropic's own report (Trend 4) confirms this is the direction the industry is heading.

### R3: Support Agent-Agnostic Orchestration with Plugin Architecture
**Supports:** G1, G5 | **Cites:** Findings 2, 5, 11

The market has too many CLI agents to bet on one. ComposioHQ's 8-layer plugin architecture (Runtime, Agent, Workspace, Tracker, SCM, Notifier, Terminal, Lifecycle) is the right abstraction. Superset's "if it runs in a terminal, it runs here" philosophy proves demand. Claudius should orchestrate any CLI agent (Claude Code, Codex, Aider, Gemini CLI) while adding the coordination intelligence that Superset lacks.

### R4: Leverage Spec-Driven Workflow as Coordination Topology Generator
**Supports:** G4, G5 | **Cites:** Findings 1, 12

CCPM (7.6k stars — most popular tool in this survey) proves that spec-driven decomposition is what developers want. Claudius already has this workflow. The gap CCPM leaves: it's a shell script collection tied to Claude Code and GitHub Issues. Claudius can own the "spec-as-coordination-protocol" pattern — where the spec document itself defines the agent topology, task boundaries, dependency graph, and merge strategy. No tool does this today.

### R5: Implement Domain-Specialized Agent Modes
**Supports:** G2, G4 | **Cites:** Findings 2, 6, 9

Factory.ai's key insight — cheaper specialized models beat expensive generalists — is directly actionable. Claudius should define agent modes (similar to Roo Code's Architect/Code/Debug/Ask) but dispatch them as separate agents in parallel rather than sequential role-switching. Example: an Architect agent plans while Code agents implement while a Test agent writes tests — all running simultaneously with different model configurations optimized per role.

### R6: Study and Fork ComposioHQ Agent Orchestrator
**Supports:** G3 | **Cites:** Finding 5

ComposioHQ/agent-orchestrator is the strongest open-source orchestration framework. Its TypeScript codebase, plugin architecture, and 3,288+ test cases make it the best candidate for study or forking. The autonomous CI feedback loop is production-tested. Claudius could build on this foundation rather than starting from scratch, adding spec-driven task decomposition and topology-aware dispatch on top.

### R7: Build for Windows/Linux First (Counter-Position Superset)
**Supports:** G1, G5 | **Cites:** Finding 11

Superset (5.2k stars) is macOS-only. This is a significant market gap. Claudius running on Windows (already the development platform per the project setup) and Linux would immediately differentiate from the most popular orchestration IDE. Combined with CLI-native architecture (no Electron overhead), Claudius can serve the developers Superset can't.

### R8: Adopt the Fresh-Context-Per-Task Pattern
**Supports:** G2, G4 | **Cites:** Findings 4, 10

The Ralph pattern and Agent Farm's auto-restart behavior converge on the same insight: long-lived agent sessions degrade. Claudius should make fresh context per task the default — each agent session starts clean, reads its task spec and relevant context files, executes, and terminates. Persistent state lives in specs and files, not in agent memory. This aligns with Claudius's existing spec-file architecture.

### R9: Address the Collaboration Paradox with Graduated Delegation
**Supports:** G4, G5 | **Cites:** Findings 3, 7

Anthropic's own data shows engineers can fully delegate only 0-20% of tasks despite 60% AI involvement. Devin 2.0's interactive planning addresses this by making the plan visible and modifiable. Claudius should implement graduated delegation levels per task: (1) plan-only (human implements), (2) implement-with-approval (agent codes, human reviews each step), (3) implement-with-checkpoint (agent codes autonomously, human reviews at completion), (4) full delegation (agent handles end-to-end). The spec's task definitions should encode which delegation level applies.

---

## Open Questions

1. **How reliable is prompt-driven coordination at scale?** Agent Farm's approach of implementing coordination through LLM prompts is elegant but untested at scale. Does it degrade as agent count increases? What's the failure mode when an agent misinterprets the coordination protocol?

2. **What are the actual 10 coordination archetypes?** Finding 1 references 10 fundamental archetypes but the article summary doesn't enumerate them all. A deeper dive into the full article would yield the complete taxonomy, which could directly inform Claudius's orchestration engine.

3. **Is git worktree isolation sufficient at 50+ agents?** Every tool uses worktrees, but does the pattern hold when agent count exceeds 50? Filesystem contention, git index locking, and merge complexity at scale are unexplored.

4. **What's the real failure rate of autonomous CI feedback loops?** ComposioHQ's "CI fails → agent fixes" loop sounds great, but how often does it converge vs. loop infinitely? What's the average number of retries before human escalation?

5. **Does domain specialization actually reduce cost?** Factory.ai claims cheaper specialized models outperform expensive generalists, but no public benchmarks exist. This claim needs validation before building Claudius's model-selection strategy around it.

6. **How does the Anthropic report's "collaboration paradox" change as models improve?** The 0-20% full delegation rate was measured in 2025-2026. If models get significantly better, does the coordination overhead still justify multi-agent architectures, or does a single better agent become sufficient?

7. **What happened to Ralph?** The original source URL (github.com/ralphai/ralph) returns 404, and the pattern exists only in community reimplementations. Is this a sign of rapid iteration or abandonment? The churn rate in this space suggests tools should be designed for pattern longevity, not implementation longevity.

8. **Can spec documents serve as a formal coordination protocol?** Claudius's spec-driven workflow is close to a formal coordination specification, but no tool has tried to compile specs into agent dispatch plans. Is there a formal semantics for spec-to-topology compilation?

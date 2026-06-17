# Claudius Full System Roadmap

> **Goal:** Deliver the complete Claudius platform from post-foundation through full system -- a workspace-grade AI engineering cockpit with persistent memory, workflow orchestration, multi-agent coordination, and reliability engineering.

> **Prerequisite:** The [claudius-foundation](../claudius-foundation/roadmap.md) roadmap must be complete (tech stack, standards, architecture basics locked).

---

## Current State

Foundation roadmap complete. All Phase 1 core features delivered:

- **1.1** Core Agent Loop — 276 tests, ClaudeCodeProvider wrapping CLI headless mode
- **1.1b** Tracing & Logging — unified frontend→backend via Tauri events
- **1.2** Terminal UI Overhaul — chat-style UI, markdown rendering, thinking/tool-use detail blocks (xterm.js removed)
- **1.3** Project & Session Browser — sidebar, JSONL parser, project scanner, session preview, registry
- **1.4** Session Lifecycle — resume, fork, config dir picker, process management, AbortOnDrop
- **1.3a** Project Management — groups, drag-drop, pin/hide, inline rename, onboarding modal
- **1.3b** Session Management — archive, multi-select, sort, floating action bar, drag-to-archive
- **1.3c** Command Palette — Ctrl+P fuzzy search with 5-tier scoring, keyboard nav

In progress: Feature refinement (1.3e) — schema migration (E-0) complete, project organization (E-2) next, then agent profiles (E-1), then UI polish (1.3f), then Phase 2.

This roadmap covers everything from "runnable skeleton" through "production platform" -- 17 features organized into 5 phases across roughly 22 weeks of post-foundation work.

---

## Features

### 1. Core Agent Loop & MCP Integration

The commodity layer that everything else sits on. A thin TAOR (Think-Act-Observe-Repeat) loop (~50 lines of core logic), tool execution dispatch, MCP client for consuming external tools, MCP server for exposing Claudius capabilities, and a pluggable edit format system starting with search/replace blocks.

- TAOR loop: think (LLM call) -> act (tool execution) -> observe (result processing) -> repeat
- MCP client consuming external tool servers
- MCP server exposing Claudius tools to other agents
- Edit format system with search/replace blocks (most reliable per Aider's research)
- Tool registration via DI tokens
- Model abstraction layer supporting Claude, GPT, and Gemini families
- Streaming response handling

### 2. Project & Session Browser

Read-only UI for discovering and browsing Claude Code projects and their sessions. The entry point into the Claudius workspace -- before you can manage sessions, you need to see what exists.

- Project discovery from `~/.claude/projects/` directory structure
- Project tree with grouping, ordering, and categories
- Session list per project with metadata extracted from JSONL session files
- Session preview (conversation summary, last activity, model used)
- Sidebar with collapsible project headers
- Lazy session loading for performance with large project histories

### 3. Session Lifecycle & Execution

Active session management -- resume, fork, create, and connect to Claude Code sessions. Process lifecycle management with config isolation for multi-account support.

- Resume existing sessions and fork from any point in a session
- Connect to already-running Claude Code sessions
- Process-starts-on-first-message (no eager process spawning)
- `CLAUDE_CONFIG_DIR` isolation for per-account Claude Code instances
- Claudius user config directory (`%LOCALAPPDATA%\Claudius\` on Windows)
- Project config persistence (per-project Claudius settings)

### 4. Workspace & Session Model

The cockpit shell. A tabbed workspace where every project, agent, and session is a visible, manageable entity. Badge indicators for at-a-glance status, split views for monitoring multiple sessions, and window management for multi-project workflows.

- Tabbed session management (create, switch, close, reorder)
- Session badges: needs input, processing, idle, error, complete
- Split view for monitoring multiple sessions simultaneously
- Drag-to-detach sessions into separate windows
- Conversation threading within sessions (topic segmentation)
- Session metadata display (account, cost, duration, model)
- Keyboard-driven navigation with vim-style bindings

### 5. Haiku Sidecar Summarizer

Context-switching accelerator. Cheap model calls auto-generate summaries at checkpoints (task completion, user prompt, error, idle timeout) in a consistent "Done | Decided | Next" format. When switching tabs, three lines tell you where things stand instead of scrolling 200 exchanges.

- Auto-summarization at checkpoint events
- Consistent three-beat format: Done, Decided, Next
- Session resume panels displayed on tab switch
- Summary history (view how a session evolved over time)
- Configurable summary triggers (task complete, error, idle, manual)
- Cost-optimized: always uses cheapest viable model (Haiku-class)

### 6. Three-Tier Memory System

The primary differentiator per research. No existing tool combines all three memory tiers with code awareness. Working memory manages the context window with intelligent compaction. Episodic memory stores session histories with semantic retrieval. Semantic memory builds a project knowledge graph of entities, relationships, conventions, and decisions.

- Working memory: context window management, intelligent compaction, "lost in the middle" mitigation
- Episodic memory: session histories, decision logs, searchable by time and topic
- Semantic memory: project knowledge graph (AST entities, dependency relationships, conventions, decisions)
- Hybrid retrieval: vector embeddings for fuzzy search + graph queries for structural relationships
- Memory extraction pipeline: auto-extract entities, decisions, and patterns from conversations
- Confidence scoring and contradiction detection
- Cross-project knowledge sharing (opt-in per project)
- Memory health monitoring and pruning

### 7. Research Engine

Deep research as a first-class workflow capability. Scout/dive/synthesize phases as structured workflow nodes with multi-source aggregation, citation tracking, and persistent research sessions. Research outputs feed directly into downstream workflow nodes.

- Three-phase workflow: scout (broad discovery) -> dive (deep investigation) -> synthesize (actionable output)
- Multi-source aggregation: web, local docs, codebase search, MCP data sources, PDFs, project memory
- Citation tracking with source linking
- Persistent, resumable research sessions
- Research outputs as typed workflow artifacts
- Branch-on-discovery: multiple viable approaches spawn comparison nodes or human decision gates

### 8. Workflow Orchestration Engine

DAG-based workflow execution with typed gate controls, artifact flow between nodes, and full lifecycle management. Brainstorm conversations produce artifacts (specs, designs, task breakdowns) that become structured pipeline inputs.

- DAG-based task graph with dependency resolution
- Gate types: auto (agent proceeds), review (pause for human), manual (human performs)
- Typed artifact flow between nodes (output of one feeds input of next)
- Workflow dashboard: full DAG visualization, status per node, what needs attention
- Decision logging: every auto-gate decision recorded with reasoning
- Pause/resume/rewind: stop workflows, adjust plans, re-run from checkpoints
- Template workflows: save and reuse patterns ("new feature end-to-end", "bug triage")
- Per-node agent and model assignment

### 9. Spec-to-Topology Compilation

The genuinely novel capability. Convert spec documents (requirements, design, tasks) into agent coordination topologies with dependency-aware dispatch. Specs define task boundaries, dependency graphs, merge strategies, and delegation levels -- becoming a coordination protocol, not just documentation.

- Spec parser: extract tasks, dependencies, and constraints from spec documents
- Topology compiler: generate a coordination DAG from parsed spec structure
- Delegation level encoding: per-task autonomy (conservative for novel, autonomous for routine)
- Dependency-aware dispatch: parallelize independent tasks, serialize dependent ones
- Merge strategy inference: detect when tasks touch overlapping files and serialize or coordinate
- Live topology updates: re-compile when specs are modified mid-workflow

### 10. Persona Gates & Multi-Perspective Review

Composable reasoning lenses that shape how agents think about problems. Multiple perspectives on the same artifact drive better outcomes. Orchestrate perspective diversity, surface conflicts, and preserve dissent.

- Persona definitions: expertise domain, priority hierarchy, review criteria, blind spots
- Composable stacking: "review as security engineer who also cares about DX"
- Multi-persona workflow nodes: run an artifact through N perspectives before proceeding
- Perspective negotiation: surface conflicts with both arguments for human decision
- Consensus gates: require N-of-M personas to approve
- Dissent logging: minority opinions preserved with reasoning
- User-defined personas alongside built-in defaults
- Model-independent: any persona can run on any model tier

### 11. Quality Gates & Review Agents

Specialized review agents at two mandatory checkpoints: spec review (pre-build) and PR gate (pre-merge). Structured severity reports with configurable review profiles per project.

- Code review agent: style, patterns, complexity, duplication, naming
- Security review agent (OWASP): injection, XSS, auth flaws, data exposure, dependency vulnerabilities
- Compliance review agent: license compatibility, data handling, regulatory requirements (configurable)
- UX review agent: accessibility, design system consistency, interaction patterns
- Severity levels: blocker (halts workflow), warning (flags for human), suggestion (logged)
- Per-project review profiles (prototype vs production strictness)
- Consistent report format across spec gate and PR gate

### 12. Git & VCS Orchestration

Multi-agent branch management with worktree isolation, automated PR creation, and proactive conflict detection. Agents work in isolated worktrees by default with merge choreography at the orchestration layer.

- Git worktree management: create, track, and clean up worktrees per agent task
- Branch strategy: automatic branch naming from spec/task context
- Automated PR creation: package changes with summary, decisions log, and test results
- Conflict detection: flag overlapping file modifications before they happen
- Merge choreography: coordinate merge order when multiple agent branches converge
- Undo/redo via git: checkpoint before risky operations, rollback on failure

### 13. Multi-Account & Usage Management

Account profiles with per-session assignment, usage dashboards, cost attribution, and weekly retrospectives. Transparent token economics across all projects, sessions, and agents. **Depends on `CLAUDE_CONFIG_DIR` isolation from Feature 3 (Session Lifecycle & Execution).**

- Account profiles: personal, work, client-x, etc.
- Per-session and per-project account assignment
- Real-time usage tracking: tokens, cost, model breakdown per session
- Usage alerts and thresholds ("personal at 80%, consider shifting load")
- Historical trends: daily/weekly burn rate, per-project cost attribution
- Weekly report card: auto-generated summary of accomplishments, decisions, costs, and patterns
- Model cost comparison: show what the same work would cost on different models

### 14. Reliability & Failure Recovery

Production-grade reliability engineering. Circuit breakers for hallucination spirals, structured error recovery in workflows, dead letter queues, and self-verification loops. The research shows 40% of agentic AI projects get cancelled due to reliability failures -- this feature prevents that.

- Hallucination circuit breakers: turn count limits, diff size limits, confidence thresholds
- Mandatory re-grounding after errors (force context re-read)
- Workflow error recovery: retry with backoff, alternate approach, fallback model, escalate to human
- Automatic rollback on downstream failure from bad upstream output
- Dead letter queue for persistently failing nodes
- Self-verification loops: agent checks its own output before marking complete
- Context decay detection and health metrics
- "I'm stuck" behavior: explicit escalation when confidence drops below threshold
- Time-budget limits per task to prevent the "Devin wasted days" problem

### 15. External Integrations & Notifications

Push notifications outside Claudius for workflow gates and session events. Webhook support for CI/CD integration. You're not always staring at the cockpit -- important events should reach you wherever you are.

- Slack/Discord notifications for workflow gates needing attention
- Email notifications for session errors and completions
- Webhook support: trigger workflows from external events (GitHub, CI/CD)
- Webhook output: report workflow results back to external systems
- Notification preferences: per-channel, per-severity, per-project filtering
- Quiet hours and batching to prevent notification fatigue

### 16. Extensibility & Plugin System

Plugin architecture for custom tools, review agents, workflow node types, and personas. MCP-based distribution following the Anthropic plugin packaging standard.

- Plugin manifest format (plugin.json + capabilities declaration)
- Extension points: tools, review agents, workflow node types, personas, edit formats
- Plugin lifecycle: install, enable, disable, uninstall, update
- MCP-based plugin distribution (plugins are MCP servers)
- Plugin isolation: plugins run in sandboxed contexts
- Plugin marketplace discovery (when Anthropic marketplace matures)
- User-defined workflow templates as shareable plugins

### 17. Project Onboarding & Cross-Project Knowledge

Auto-indexing new repositories with convention detection, framework identification, and cross-project pattern sharing. Zero-to-productive in minutes when opening a new codebase.

- Auto-index on first open: detect language, framework, conventions, entry points, test patterns
- Convention inference: naming patterns, file organization, error handling style, commit format
- Suggested initial configuration based on detected patterns
- Cross-project pattern library: conventions learned in one project available to others (opt-in)
- Re-index on demand when project structure changes significantly
- Onboarding report: "here's what I learned about this codebase"

---

## Dependency Graph

```
Phase 1: Core Infrastructure (Weeks 1-6)
  [1. Core Agent Loop & MCP] ............. COMPLETE
        |
        v
  [2. Project & Session Browser] -------- depends on ---> [1]
        |
        v
  [3. Session Lifecycle & Execution] ---- depends on ---> [2]

Phase 2: Cockpit Shell (Weeks 7-10)
  [4. Workspace & Session Model] -------- depends on ---> [3]
        |
        v
  [5. Haiku Sidecar Summarizer] --------- depends on ---> [1, 4]

Phase 3: Intelligence Layer (Weeks 11-17)
  [6. Three-Tier Memory] ---------------- depends on ---> [1, 3]
        |
        v
  [7. Research Engine] ------------------ depends on ---> [6, 8]
        |
  [8. Workflow Orchestration Engine] ---- depends on ---> [1, 3]
        |
        v
  [9. Spec-to-Topology Compilation] ---- depends on ---> [8]

Phase 4: Quality & Coordination (Weeks 15-21)
  [10. Persona Gates] ------------------- depends on ---> [1, 8]
        |
        v
  [11. Quality Gates & Review Agents] --- depends on ---> [10, 8, 12]
        |
  [12. Git & VCS Orchestration] --------- depends on ---> [1, 8]

Phase 5: Platform & Ecosystem (Weeks 19-24)
  [13. Multi-Account & Usage] ----------- depends on ---> [1, 3, 4]
  [14. Reliability & Failure Recovery] --- depends on ---> [1, 8]
  [15. External Integrations] ----------- depends on ---> [8, 4]
  [16. Extensibility & Plugin System] --- depends on ---> [1, 8, 10]
  [17. Project Onboarding] -------------- depends on ---> [6]
```

**Key dependency chains:**
- Agent Loop [1] is the universal dependency -- everything needs it
- Project & Session Browser [2] -> Session Lifecycle [3] is the new critical path through Phase 1, replacing the old Session Persistence feature
- Session Lifecycle [3] must exist before Workspace [4] can manage sessions
- Multi-Account [13] depends on Session Lifecycle [3] for `CLAUDE_CONFIG_DIR` isolation
- Workflow Engine [8] is the second critical path -- Research [7], Spec Compilation [9], Quality Gates [11], Git Orchestration [12], and Integrations [15] all build on it
- Memory [6] feeds Research [7] and Project Onboarding [17]
- Persona Gates [10] feed Quality Gates [11] (review agents are personas)

**Parallelism opportunities:**
- Phases overlap intentionally. Within Phase 3, Memory [6] and Workflow Engine [8] can be built in parallel
- Phase 4 features (Persona Gates, Git Orchestration) can start as soon as Workflow Engine [8] is ready, even if Phase 3 isn't fully complete
- Phase 5 features are largely independent of each other and can be parallelized

---

## Phasing Summary

| Phase | Weeks | Features | Theme |
|-------|-------|----------|-------|
| 1 -- Core Infrastructure | 1-6 | 1, 2, 3 | "It runs, browses, and connects" |
| 2 -- Cockpit Shell | 7-10 | 4, 5 | "It's usable" |
| 3 -- Intelligence Layer | 11-17 | 6, 7, 8, 9 | "It thinks and plans" |
| 4 -- Quality & Coordination | 15-21 | 10, 11, 12 | "It reviews and coordinates" |
| 5 -- Platform & Ecosystem | 19-24 | 13, 14, 15, 16, 17 | "It scales and integrates" |

**Completed:** Feature 1 (Core Agent Loop & MCP), Terminal UI Overhaul (Phase 1.2), Tracing & Logging, Feature 2 (Project & Session Browser), Feature 3 (Session Lifecycle & Execution), plus sub-roadmap specs 1.3a (Project Management), 1.3b (Session Management), 1.3c (Command Palette). **Next:** Feature refinement (Phase 1.3e), then UX polish (Phase 1.3d), then Phase 2.

Note: The original Session Persistence & Crash Recovery feature was replaced by two more focused features: Project & Session Browser (read-only discovery) and Session Lifecycle & Execution (active management + config isolation). This decomposition better matches the incremental delivery model and unblocks multi-account support through `CLAUDE_CONFIG_DIR` isolation.

---

## Beyond This Milestone

With the full system delivered, the next frontier is:

- **Agent-agnostic orchestration:** Orchestrate not just Claudius agents but external CLI agents (Claude Code, Codex, Aider, Gemini CLI)
- **A2A protocol support:** Agent-to-agent coordination following the emerging standard
- **GitHub Agentic Workflows integration:** Operate as an agent engine within GitHub Actions
- **Event-driven triggers:** Reactive automation following Cursor's Automations model (webhooks, issue events, PR events)
- **Self-improving harness:** The agent recommends improvements to its own constraints, tests, and linting -- the flywheel that makes the harness progressively smarter

---

## Open Questions

### ~~OQ-1: TUI Framework Selection~~ DECIDED (SUPERSEDED)

**Decision:** Tauri GUI with Vue 3 frontend -- not TUI. Resolved during foundation roadmap (OQ-3). Terminal UI Overhaul (Phase 1.2) complete with chat-style UI.

### OQ-2: Workflow Engine -- Build or Adapt?

The workflow engine (Feature 8) is a significant piece of infrastructure. Options: (A) build custom graph-based state machine, (B) adapt Mastra's workflow engine as a library, (C) use a general-purpose workflow library. The research leans toward custom (framework-free), but the workflow engine alone could justify using a library.

**Impact:** Features 7, 8, 9, 11, 12, 15

### OQ-3: Memory Storage Backend (Confirmation)

The research recommends SQLite + Kuzu (embedded graph DB). This was flagged in the foundation roadmap as OQ-7.3. Needs final confirmation before Feature 6 work begins.

**Impact:** Features 6, 17

### OQ-4: Sandboxing Strategy for Plugin Isolation

Feature 16 (Plugin System) requires sandboxed execution for third-party plugins. Options: (A) container-based (Docker), (B) OS-level (Landlock/seccomp/Seatbelt), (C) V8 isolates, (D) process-level with permission restrictions. The research recommends hybrid (D in foundation, containers for plugins).

**Impact:** Features 14, 16

### OQ-5: Notification Provider Architecture

Feature 15 (External Integrations) needs to decide on notification infrastructure. Options: (A) direct SDK integration per platform (Slack API, Discord API, SMTP), (B) notification aggregation service (Novu, Knock), (C) webhook-only with user-configured destinations.

**Impact:** Feature 15

### OQ-6: Multi-Agent Model -- Processes or Threads?

When running multiple agents in parallel (Features 9, 12), should each agent be a separate OS process (true isolation, higher overhead) or a thread/worker within the main process (shared memory, lower overhead, more complex)?

**Impact:** Features 8, 9, 12

### OQ-7: Persona Definition Format

Feature 10 requires a persona definition schema. Should personas be defined in (A) YAML/JSON config files, (B) TypeScript modules with typed interfaces, (C) markdown documents (like a sibling project's character bibles), or (D) a hybrid with structured data + freeform prompt sections?

**Impact:** Features 10, 11, 16

### OQ-8: Cross-Project Knowledge Boundaries

Feature 17 enables sharing knowledge across projects. What are the privacy boundaries? Options: (A) explicit opt-in per project per knowledge category, (B) workspace-level sharing (all projects in a workspace share), (C) global knowledge base with per-project overlays.

**Impact:** Features 6, 17

### OQ-9: Reliability Thresholds -- Who Decides?

Feature 14 implements circuit breakers and confidence thresholds. Should default thresholds be (A) hardcoded conservative defaults with user override, (B) learned from project history, (C) configurable per-spec or per-workflow? The research suggests graduated delegation (per-task), but the mechanism needs design.

**Impact:** Feature 14

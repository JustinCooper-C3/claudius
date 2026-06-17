# AI Coding Landscape — Phase 2: Scout Index

> Research Project: `20260306-ai-coding-landscape`
> Phase: 2 — Scout Research
> Date: 2026-03-06
> Status: Scouting in progress

---

## Index

Scouts catalog findings here. Deep-dive agents claim entries by changing status to `claimed`.

**Status key:** `unclaimed` | `claimed` | `completed` | `skip`

---

<!-- Scout: Agentic IDE Tools -->

## Scout: Agentic IDE Tools

> Scouted: 2026-03-06

---

### Finding: Cursor Launches "Automations" — Event-Driven Agent Orchestration
- **Source:** https://techcrunch.com/2026/03/05/cursor-is-rolling-out-a-new-system-for-agentic-coding/
- **Relevance:** high to G1, G4
- **Key insight (1-2 sentences):** Cursor (by Anysphere) just shipped "Automations" — agents that trigger from codebase changes, Slack messages, or timers, turning the IDE into an event-driven agent platform. Their revenue hit $2B ARR, doubling in 3 months, validating that agentic coding is a real market not just a feature.
- **Worth deep dive:** yes

---

### Finding: Cursor's RAG-Based Codebase Indexing and Context Architecture
- **Source:** https://cursor.com/features
- **Relevance:** high to G2, G4
- **Key insight (1-2 sentences):** Cursor's competitive moat is advanced RAG indexing of entire repositories, with @-mention symbols (@Codebase, @Docs, @Git) giving the model targeted access to dependency graphs, documentation, and git history. Their "autonomy slider" design — from Tab completion to fully agentic Composer mode — is a UX pattern worth studying.
- **Worth deep dive:** yes

---

### Finding: Windsurf (ex-Codeium) Acquired by Cognition AI for $250M — Cascade Agent Architecture
- **Source:** https://www.taskade.com/blog/windsurf-review
- **Relevance:** high to G1, G2
- **Key insight (1-2 sentences):** Windsurf's "Cascade" agent handles multi-file reasoning, terminal command execution, and repository-scale comprehension, with a persistent Memory layer that learns coding patterns across sessions. Cognition (Devin's parent) acquiring Windsurf signals convergence between IDE-integrated agents and fully autonomous agents.
- **Worth deep dive:** yes

---

### Finding: Cline — Open Source Agentic Coding Agent (TypeScript, 5M+ Installs)
- **Source:** https://github.com/cline/cline
- **Relevance:** high to G2, G3
- **Key insight (1-2 sentences):** Cline is the most-installed open source agentic VS Code extension, written in TypeScript with esbuild bundling, featuring Plan/Act dual modes, checkpoint-based rollback, browser automation, MCP tool integration, and human-in-the-loop approval for every action. Its architecture (src/webview-ui/cli/proto structure) is directly inspectable and forkable.
- **Worth deep dive:** yes

---

### Finding: Roo Code Fork of Cline — Multi-Agent Role-Based Execution
- **Source:** https://www.qodo.ai/blog/roo-code-vs-cline/
- **Relevance:** high to G2, G3, G4
- **Key insight (1-2 sentences):** Roo Code forked Cline to add multi-agent, role-driven execution with custom modes for different task types — a fundamentally different architecture from Cline's single-agent stepwise planning. The fork war (Cline vs Roo Code vs Kilo Code) shows that the open source agent extension space is fragmenting around architectural philosophy: single-agent transparency vs multi-agent specialization.
- **Worth deep dive:** yes

---

### Finding: Continue.dev — Model-Agnostic, Local-First, Modular Open Source Architecture
- **Source:** https://docs.continue.dev/
- **Relevance:** high to G2, G3
- **Key insight (1-2 sentences):** Continue uses a modular architecture (IDE Extension + CLI + Core + Hub + LLM Providers) with a local-first privacy stance, supporting VS Code and JetBrains. Their "Instinct" open model for predicting next edits and the headless CLI agent mode (cn) for CI/automation represent a different bet: AI as infrastructure layer rather than copilot.
- **Worth deep dive:** yes

---

### Finding: Zed's Philosophy — "LLMs Automate Typing, Not Thinking"
- **Source:** https://zed.dev/blog/on-programming-with-agents
- **Relevance:** high to G2, G4, G5
- **Key insight (1-2 sentences):** Zed's agent architecture runs inside a native Rust/GPU-accelerated editor (no Electron), with agents that create PLAN.md files before coding and use LSP-aware refactoring. Their philosophy of "only deploy agents for tasks you already understand" and treating agent output like external contributions is a contrarian design stance worth examining.
- **Worth deep dive:** yes

---

### Finding: Aider — Git-Native Terminal Agent with Repository Mapping
- **Source:** https://github.com/Aider-AI/aider
- **Relevance:** high to G2, G3
- **Key insight (1-2 sentences):** Aider (39K GitHub stars, 4.1M installs) pioneered terminal-based AI pair programming with a unique repo-map architecture — generating function signature maps of entire codebases to give LLMs structural context without consuming full file contents. Its Git-first approach (auto-staging, auto-commits) treats version control as a core agent primitive, not an afterthought.
- **Worth deep dive:** yes

---

### Finding: Anthropic 2026 Agentic Coding Trends Report — Multi-Agent Coordination as Key Pattern
- **Source:** https://resources.anthropic.com/hubfs/2026%20Agentic%20Coding%20Trends%20Report.pdf
- **Relevance:** high to G2, G4
- **Key insight (1-2 sentences):** Anthropic's own report identifies the shift from single-agent to multi-agent architectures (orchestrator + specialized workers) as a defining 2026 trend, with Rakuten demonstrating Claude Code completing a complex task in a 12.5M-line codebase autonomously in 7 hours. Four strategic priorities: multi-agent coordination, AI-automated review, expanding beyond engineering teams, and security-first architecture.
- **Worth deep dive:** yes

---

### Finding: The Unsolved Problems — Context Decay, Prompt Rot, and Enterprise-Scale Failure Modes
- **Source:** https://venturebeat.com/ai/why-ai-coding-agents-arent-production-ready-brittle-context-windows-broken
- **Relevance:** high to G5
- **Key insight (1-2 sentences):** VentureBeat and Stack Overflow document that all current agents suffer from context window fragmentation on long tasks, "prompt decay" where system prompts lose effectiveness over time, and inability to maintain consistent state across large monorepos. Nobody has solved reliable long-running agent sessions, cross-file consistency at enterprise scale, or graceful context compaction — these are wide-open gaps for Claudius.
- **Worth deep dive:** yes

---

<!-- Scout: Workflow Orchestration Platforms -->

## Scout: Workflow Orchestration Platforms

> Scouted: 2026-03-06

---

### Finding: Factory.ai Droids — Agent-Native SDLC Coverage with Multi-Model Trajectories
- **Source:** https://factory.ai/news/code-droid-technical-report
- **Relevance:** high to G1, G2, G4
- **Key insight (1-2 sentences):** Factory's Code Droid leverages different LLMs for different sub-tasks, generates multiple solution trajectories and validates them via tests, and wraps everything in DroidShield (real-time static analysis for security/IP). Their "context-first" architecture ingests org data from GitHub, Jira, Slack, PagerDuty with real-time indexing so agents onboard like seasoned engineers.
- **Worth deep dive:** yes

---

### Finding: Devin 2.0 — Interactive Planning and Multi-Agent Dispatch
- **Source:** https://cognition.ai/blog/devin-2
- **Relevance:** high to G1, G2, G4
- **Key insight (1-2 sentences):** Devin 2.0 introduced Interactive Planning (agent scans codebase, proposes plans, human refines before execution) and multi-agent dispatch where one Devin instance spawns sub-tasks to parallel Devin instances in isolated VMs. Their specialized 32B "Kevin" model outperforms frontier models on specific coding tasks -- showing the value of domain-specific fine-tuning.
- **Worth deep dive:** yes

---

### Finding: Devin's Real-World Failure Modes — The Autonomy Trap
- **Source:** https://futurism.com/first-ai-software-engineer-devin-bungling-tasks
- **Relevance:** high to G4, G5
- **Key insight (1-2 sentences):** Independent testing found ~15% success rate on complex tasks, with Devin spending days pursuing impossible solutions rather than recognizing blockers. The autonomous nature that seemed promising became a liability -- unpredictable failures and inability to know when to stop are the core unsolved problems in agentic coding.
- **Worth deep dive:** yes

---

### Finding: CodeRabbit's Hybrid Pipeline-Agentic Architecture for Code Review
- **Source:** https://www.coderabbit.ai/blog/pipeline-ai-vs-agentic-ai-for-code-reviews-let-the-model-reason-within-reason
- **Relevance:** high to G2, G4
- **Key insight (1-2 sentences):** CodeRabbit argues context curation matters more than architecture choice, implementing a hybrid approach: deterministic pipeline (40+ linters/scanners, AST-based symbol lookups) feeds curated context to LLMs rather than letting agents wander through tool invocations. Their infrastructure uses Google Cloud Run with Cloud Tasks queue decoupling and dual-layer sandboxing (microVM + Jailkit).
- **Worth deep dive:** yes

---

### Finding: ComposioHQ Agent Orchestrator — Open Source Parallel Agent Fleet Management
- **Source:** https://github.com/ComposioHQ/agent-orchestrator
- **Relevance:** high to G2, G3, G5
- **Key insight (1-2 sentences):** Open-source TypeScript orchestrator with 8 swappable plugin slots (agent, runtime, workspace, tracker, SCM, notifier, terminal, lifecycle) -- agent-agnostic (Claude Code/Codex/Aider), runtime-agnostic (tmux/Docker), tracker-agnostic (GitHub/Linear). Reaction system auto-handles CI failures (retry), review comments (address + escalate on timeout), and approved PRs (auto-merge) -- a concrete implementation of the feedback loop that most platforms hand-wave about.
- **Worth deep dive:** yes

---

### Finding: GitHub Agentic Workflows — Markdown-Defined Agent Automation in CI/CD
- **Source:** https://github.blog/ai-and-ml/automate-repository-tasks-with-github-agentic-workflows/
- **Relevance:** high to G1, G2, G5
- **Key insight (1-2 sentences):** GitHub's February 2026 technical preview lets you define agent workflows in plain Markdown files under .github/workflows/, supporting multiple agent engines (Copilot CLI, Claude Code, OpenAI Codex). Security model gives agents read-only repo access with firewall-constrained internet and sanitized user content -- a strong pattern for sandboxed agent execution.
- **Worth deep dive:** yes

---

### Finding: Codegen.com — Full-Stack Agent Platform with Convention Enforcement
- **Source:** https://docs.codegen.com/
- **Relevance:** medium to G1, G2
- **Key insight (1-2 sentences):** Codegen differentiates by letting teams define and enforce coding conventions in-repo that agents automatically read and apply, plus fine-grained permission controls over agent capabilities. SOC 2 Type II certified with isolated execution environments -- positioned as the enterprise-friendly alternative to Devin.
- **Worth deep dive:** no

---

### Finding: OpenHands (ex-OpenDevin) — Open Source AI Developer Platform with 65K+ Stars
- **Source:** https://github.com/OpenHands/OpenHands
- **Relevance:** high to G3, G2
- **Key insight (1-2 sentences):** MIT-licensed Python platform that scales from one to thousands of agents, model-agnostic, with Docker/K8s isolation. Solves 50%+ of real GitHub issues on SWE-bench and raised $18.8M -- the most mature open-source alternative to Devin with a composable SDK for defining custom agents.
- **Worth deep dive:** yes

---

### Finding: Human-in-the-Loop Checkpoint Patterns for Coding Agents
- **Source:** https://martinfowler.com/articles/exploring-gen-ai/humans-and-agents.html
- **Relevance:** high to G2, G5
- **Key insight (1-2 sentences):** The emerging pattern stack includes approval flows (pause at predetermined checkpoints), multi-stage gates (durable waits spanning hours/days), and escalation-based checkpoints for destructive actions. LangGraph's interrupt() function is becoming the reference implementation for pause-and-resume in agent graphs -- but nobody has nailed this specifically for coding workflows beyond basic PR review.
- **Worth deep dive:** yes

---

### Finding: Sweep AI — JetBrains-Focused Agent with GitHub Issue-to-PR Pipeline
- **Source:** https://github.com/sweepai/sweep
- **Relevance:** medium to G1, G3
- **Key insight (1-2 sentences):** Open-source agent that takes GitHub issues/Jira tickets and autonomously produces PRs, with human approval required before merge. Pivoted from pure GitHub bot to JetBrains IDE integration with next-edit autocomplete -- illustrating the market pressure to move from async agents to real-time IDE copilots.
- **Worth deep dive:** no

---

<!-- Scout: Claude Code Extensions & Wrappers -->

## Scout: Claude Code Extensions & Wrappers

> Scouted: 2026-03-06

---

### Finding: Anthropic Official Plugin Marketplace & Plugin System
- **Source:** https://github.com/anthropics/claude-plugins-official
- **Relevance:** high to G1, G2, G4
- **Status:** `unclaimed`
- **Key insight (1-2 sentences):** Anthropic launched an official plugin marketplace with 9,000+ plugins (only ~50-100 production-ready). Plugins are directories with Markdown and JSON files -- no build step, no registry approval. The extension model includes slash commands, hooks (7 event types), subagents, and MCP servers. Enterprise marketplace launched Feb 2026. This is the platform Claudius must either integrate with or differentiate from.
- **Worth deep dive:** yes

---

### Finding: Claude Code Agent Farm -- 20+ Parallel Agents with Tmux Orchestration
- **Source:** https://github.com/Dicklesworthstone/claude_code_agent_farm
- **Relevance:** high to G2, G3, G4
- **Status:** `unclaimed`
- **Key insight (1-2 sentences):** Orchestration framework for running 20+ Claude Code agents in parallel with automated bug fixing, best-practices sweeps, lock-based coordination, and real-time tmux monitoring. Represents the "brute force parallelism" approach to scaling Claude Code -- lock-based coordination is a key architectural pattern worth studying.
- **Worth deep dive:** yes

---

### Finding: Ralph TUI -- Autonomous Agent Loop Orchestrator
- **Source:** https://github.com/subsy/ralph-tui
- **Relevance:** high to G1, G2, G3
- **Status:** `unclaimed`
- **Key insight (1-2 sentences):** Terminal UI connecting AI coding assistants (Claude Code, OpenCode, Gemini CLI, Codex, Kiro CLI) to task trackers, running them in autonomous loops with intelligent task selection, error handling, and session persistence. Agent-agnostic design with cross-iteration context -- the closest existing tool to what Claudius aims to become as an orchestration layer above Claude Code.
- **Worth deep dive:** yes

---

### Finding: claude-esp -- Real-Time Hidden Output Streaming TUI
- **Source:** https://github.com/phiat/claude-esp
- **Relevance:** high to G2, G3, G5
- **Status:** `unclaimed`
- **Key insight (1-2 sentences):** Go-based TUI streaming Claude Code's hidden output (thinking, tool calls, subagents) to a separate terminal in real-time with multi-session viewing, hierarchical tree view, and automatic subagent tracking. Observability tooling is an underserved niche -- most tools focus on orchestration, not introspection into what the agent is actually doing.
- **Worth deep dive:** yes

---

### Finding: learn-claude-code -- "Bash Is All You Need" Educational Agent Build
- **Source:** https://github.com/shareAI-lab/learn-claude-code
- **Relevance:** high to G2, G3
- **Status:** `unclaimed`
- **Key insight (1-2 sentences):** A 12-session progressive tutorial building a nano Claude Code clone from scratch, starting with a 30-line agent loop (one tool + one loop = agent). Covers agent loop, tool design, explicit planning, context management, knowledge injection, and worktree task isolation -- invaluable for understanding the minimal viable architecture of a coding agent.
- **Worth deep dive:** yes

---

### Finding: Claude Code Internals Blog Series -- 15-Part Reverse-Engineered Architecture
- **Source:** https://kotrotsos.medium.com/claude-code-internals-part-1-high-level-architecture-9881c68c799f
- **Relevance:** high to G2, G4
- **Status:** `unclaimed`
- **Key insight (1-2 sentences):** 15-part series reverse-engineering Claude Code v2.0.76, revealing: single-threaded master loop with real-time steering, LSP server for structured codebase understanding, TodoWrite for planning, vendored ripgrep + Tree-sitter WASM for code search/parsing. Essential for understanding what to replicate or improve in Claudius's own agent loop.
- **Worth deep dive:** yes

---

### Finding: Claude Skills Automation -- Zero-Friction Memory via Hooks
- **Source:** https://github.com/Toowiredd/claude-skills-automation
- **Relevance:** medium to G2, G3, G5
- **Status:** `unclaimed`
- **Key insight (1-2 sentences):** Automated memory and context management using Claude Code hooks with zero manual intervention -- context restoration and decision tracking across sessions. Addresses a top community pain point (session context loss) with open GitHub issues #2954 and #14227 showing significant demand.
- **Worth deep dive:** no

---

### Finding: claude-mem -- AI-Compressed Session Memory Plugin
- **Source:** https://github.com/thedotmack/claude-mem
- **Relevance:** medium to G2, G3, G5
- **Status:** `unclaimed`
- **Key insight (1-2 sentences):** Plugin capturing everything Claude does during sessions, compressing it via the Claude Agent SDK into SQLite, and injecting relevant context into future sessions. Uses AI-based compression rather than rule-based hooks -- memory persistence across sessions remains a top community complaint and clear opportunity area.
- **Worth deep dive:** no

---

### Finding: oh-my-claudecode -- Teams-First Multi-Agent Orchestration
- **Source:** https://github.com/Yeachan-Heo/oh-my-claudecode
- **Relevance:** medium to G1, G2, G3
- **Status:** `unclaimed`
- **Key insight (1-2 sentences):** Teams-first orchestration using "Team" as the canonical coordination surface, with legacy swarm keyword/skill removed. Represents a shift from swarm/farm metaphors toward structured team-based agent collaboration -- worth comparing against Agent Farm and Ralph approaches.
- **Worth deep dive:** no

---

### Finding: Claude Code Rate Limit Backlash & Workaround Culture
- **Source:** https://www.theregister.com/2026/01/05/claude_devs_usage_limits/
- **Relevance:** medium to G1, G4, G5
- **Status:** `unclaimed`
- **Key insight (1-2 sentences):** Developers reported ~60% reduction in token limits, sparking community backlash on Discord and Reddit. Workaround culture emerged: /compact for context reduction, fresh sessions (5x10 cheaper than 1x50), off-peak usage, hybrid model selection -- creating a market opportunity for tools that optimize token usage and abstract rate limit pain.
- **Worth deep dive:** no

---

<!-- Scout: Open Source Agentic Frameworks -->

## Scout: Open Source Agentic Frameworks

> Scouted: 2026-03-06

---

### Finding: LangGraph -- Graph-Based Stateful Agent Orchestration (34.5M Monthly Downloads)
- **Source:** https://www.langchain.com/langgraph
- **Relevance:** high to G1, G2, G3
- **Key insight (1-2 sentences):** LangGraph models agent workflows as directed graphs with nodes (functions/LLM calls) and conditional edges, with built-in state persistence via checkpointing. Leads enterprise adoption at 34.5M monthly downloads with shared-state architecture and ACP-style message bus for structured, persistent inter-agent communication.
- **Worth deep dive:** yes
- **Status:** `unclaimed`

---

### Finding: CrewAI -- Role-Based Crews + Event-Driven Flows Architecture
- **Source:** https://github.com/crewAIInc/crewAI
- **Relevance:** high to G1, G2, G4
- **Key insight (1-2 sentences):** CrewAI splits orchestration into two primitives: Crews (autonomous role-based agent teams) and Flows (event-driven workflow control that delegates to Crews). Built from scratch without LangChain dependencies, claims 5.7x faster deployment than competitors for structured business tasks -- over 100k developers certified.
- **Worth deep dive:** yes
- **Status:** `unclaimed`

---

### Finding: AutoGen / Microsoft Agent Framework -- Layered Architecture with Enterprise Convergence
- **Source:** https://github.com/microsoft/autogen
- **Relevance:** high to G1, G2, G3
- **Key insight (1-2 sentences):** AutoGen (55.2k GitHub stars) uses a layered architecture -- Core API (async message passing, event-driven agents, distributed runtime), AgentChat API (opinionated rapid prototyping), and Extensions API. Microsoft is converging AutoGen + Semantic Kernel into "Microsoft Agent Framework" targeting 1.0 GA by end of Q1 2026 with cross-language .NET/Python support.
- **Worth deep dive:** yes
- **Status:** `unclaimed`

---

### Finding: OpenHands -- Composable SDK with Hierarchical Agent Delegation for Coding
- **Source:** https://github.com/OpenHands/OpenHands
- **Relevance:** high to G1, G2, G3, G5
- **Key insight (1-2 sentences):** OpenHands is the closest open-source analog to what Claudius aims to be -- an AI software developer that writes code, runs commands, and browses the web in sandboxed environments. Supports hierarchical agent delegation with specialized agent templates (CodeActAgent, BrowserAgent, Micro-agents) and solves 50%+ of real GitHub issues on SWE-bench.
- **Worth deep dive:** yes
- **Status:** `unclaimed`

---

### Finding: Pydantic AI -- Type-Safe FSM Execution Engine with Durable Agent State
- **Source:** https://github.com/pydantic/pydantic-ai
- **Relevance:** high to G2, G4
- **Key insight (1-2 sentences):** Pydantic AI uses a finite state machine execution model (pydantic-graph) with typed nodes (UserPromptNode, ModelRequestNode, CallToolsNode, End), providing compile-time safety that other frameworks lack. Standout feature is durable execution -- agents persist progress across API failures and restarts, enabling true human-in-the-loop workflows. Production-stable March 2026.
- **Worth deep dive:** yes
- **Status:** `unclaimed`

---

### Finding: Mastra -- The Only Major TypeScript-First Agent Framework (300K+ Weekly NPM Downloads)
- **Source:** https://github.com/mastra-ai/mastra
- **Relevance:** high to G1, G2, G3
- **Key insight (1-2 sentences):** From the team behind Gatsby (YC W25, $13M seed), Mastra is the only major TypeScript-native agent framework with 300k+ weekly npm downloads and 19.4k GitHub stars. Provides workflows, agents, RAG, and evals as primitives with human-in-the-loop suspension -- directly relevant to Claudius since we build in the JS/TS ecosystem.
- **Worth deep dive:** yes
- **Status:** `unclaimed`

---

### Finding: OpenAI Agents SDK -- Lightweight Five-Primitive Design with Handoff Pattern
- **Source:** https://github.com/openai/openai-agents-python
- **Relevance:** medium to G2, G4
- **Key insight (1-2 sentences):** OpenAI's production successor to Swarm distills multi-agent orchestration to five primitives: Agents, Handoffs, Guardrails, Sessions, and Tracing. Handoffs are modeled as tools visible to the LLM (e.g., `transfer_to_refund_agent`), making agent delegation a first-class concept without complex orchestration layers -- an elegant pattern worth borrowing.
- **Worth deep dive:** no
- **Status:** `unclaimed`

---

### Finding: smolagents (Hugging Face) -- Radical Minimalism and Code-as-Action Pattern
- **Source:** https://github.com/huggingface/smolagents
- **Relevance:** medium to G2, G4
- **Key insight (1-2 sentences):** The entire core is under 1,000 lines in agents.py -- a radical simplicity bet. CodeAgent writes actions as executable Python snippets rather than using tool-calling JSON, which is a fundamentally different approach to agent tool use that eliminates the serialization overhead of structured tool calls.
- **Worth deep dive:** no
- **Status:** `unclaimed`

---

### Finding: MCP + A2A -- The Emerging Protocol Layer for Agent Interoperability
- **Source:** https://arxiv.org/abs/2505.02279
- **Relevance:** high to G2, G4, G5
- **Key insight (1-2 sentences):** Two complementary open protocols are becoming the standard plumbing: MCP (Anthropic, now Linux Foundation) connects agents to tools/data via JSON-RPC 2.0, while A2A (Google, 50+ partners) handles agent-to-agent discovery and coordination via Agent Cards. Any framework that ignores these protocols will be an island -- Claudius should be MCP-native and A2A-aware from day one.
- **Worth deep dive:** yes
- **Status:** `unclaimed`

---

### Finding: The Memory Gap -- Persistent Cross-Session Agent Memory Remains the Biggest Unsolved Problem
- **Source:** https://arxiv.org/abs/2512.13564
- **Relevance:** high to G5
- **Key insight (1-2 sentences):** Despite all the framework activity, persistent agent memory across sessions remains fragmented and poorly solved -- vector DB integrations are bolted on as afterthoughts, context windows hit practical limits at 32-64k tokens despite 2M theoretical capacity, and no framework has a coherent memory architecture spanning working, episodic, and semantic memory. This is the gap Claudius can own, especially with a sibling project's memory research as a head start.
- **Worth deep dive:** yes
- **Status:** `unclaimed`

---

<!-- Scout: Emerging & Underground Projects -->

## Scout: Emerging & Underground Projects

> Scouted: 2026-03-06

---

### Finding: OpenCode — Open Source Terminal-Native Claude Code Competitor
- **Source:** https://github.com/opencode-ai/opencode
- **Relevance:** high to G1, G2, G3
- **Key insight (1-2 sentences):** Open source terminal AI coding agent with 100K+ GitHub stars, built with Go and Bubble Tea TUI. Features dual-agent architecture (build agent + read-only plan agent), SQLite persistence, LSP support, and multi-provider backends — a direct open source analog to Claude Code worth deep study.
- **Worth deep dive:** yes
- **Status:** `unclaimed`

---

### Finding: Superset — Multi-Agent Orchestration IDE for CLI Coding Agents
- **Source:** https://github.com/superset-sh/superset
- **Relevance:** high to G1, G2, G4
- **Key insight (1-2 sentences):** TypeScript-based "IDE for the AI Agents Era" that runs multiple CLI agents (Claude Code, Codex, Gemini CLI, etc.) in parallel git worktrees with a unified monitoring dashboard, built-in diff viewer, and editor. Connected to the Mastra framework (from the Gatsby team) for building AI agent applications — interesting convergence of agent orchestration and dev tooling.
- **Worth deep dive:** yes
- **Status:** `unclaimed`

---

### Finding: CCPM — Claude Code Project Management via GitHub Issues + Worktrees
- **Source:** https://github.com/automazeio/ccpm
- **Relevance:** high to G2, G3, G5
- **Key insight (1-2 sentences):** Project management system that uses GitHub Issues as the source of truth for task orchestration, with each Claude Code agent working in isolated git worktrees. Claims to cut shipping time in half — the workflow (Brainstorm -> PRD -> Epic -> Tasks -> parallel execution) is remarkably similar to Claudius's spec-driven approach and worth comparing architectures.
- **Worth deep dive:** yes
- **Status:** `unclaimed`

---

### Finding: Mother MCP — Auto-Provisioning Agent Skills Based on Project Context
- **Source:** https://github.com/dmgrok/mcp_mother_skills
- **Relevance:** high to G2, G4, G5
- **Key insight (1-2 sentences):** MCP server that auto-detects your tech stack (via GitHub SBOM, Specfy analyser, or local scanning for 700+ technologies) and dynamically installs relevant coding skills into .claude/skills or .codex/skills. Solves the "monolithic CLAUDE.md" problem by modularizing agent instructions — a pattern Claudius should seriously consider adopting.
- **Worth deep dive:** yes
- **Status:** `unclaimed`

---

### Finding: Code Conductor — GitHub-Native Parallel Agent Orchestration
- **Source:** https://github.com/ryanmac/code-conductor
- **Relevance:** medium to G2, G3
- **Key insight (1-2 sentences):** Agents autonomously claim GitHub Issues, work in isolated worktrees, implement, and ship PRs. Lightweight orchestration layer on top of existing tools rather than a new agent — the "coordination protocol" approach vs. "build a new agent" approach is a strategic fork worth understanding.
- **Worth deep dive:** no
- **Status:** `unclaimed`

---

### Finding: Goose by Block — Extensible Open Source Agent Framework with MCP-First Architecture
- **Source:** https://github.com/block/goose
- **Relevance:** high to G1, G2, G3
- **Key insight (1-2 sentences):** Rust-based agent framework (Apache 2.0) from Block/Square with workspace crates architecture (goose core, goose-cli, goose-server, goose-mcp) and MCP as the primary extension mechanism. Model-agnostic with multi-model config for cost optimization — the crate-level separation and MCP-first extensibility model is a clean architecture reference for Claudius.
- **Worth deep dive:** yes
- **Status:** `unclaimed`

---

### Finding: Conductor App — Mac-Native Parallel Agent Runner with Git Worktree Isolation
- **Source:** https://www.conductor.build/
- **Relevance:** medium to G1, G4
- **Key insight (1-2 sentences):** Mac desktop app (not open source) for running multiple Claude Code and Codex agents in parallel, each in its own git worktree with a visual monitoring dashboard. Currently macOS-only — the Windows/Linux gap here is a potential positioning opportunity for Claudius's parallel execution story.
- **Worth deep dive:** no
- **Status:** `unclaimed`

---

### Finding: OneContext & The Agent Memory Problem — Persistent Context Layers
- **Source:** https://supergok.com/onecontext-persistent-context-layer-ai-coding-agents/
- **Relevance:** high to G2, G4, G5
- **Key insight (1-2 sentences):** Tackles the biggest unsolved problem in AI coding: context amnesia across sessions. Introduces a tiered memory architecture mirroring CPU cache hierarchies: L1 (always-loaded config), L2 (on-demand files), L3 (session history with compaction), L4 (external retrieval). This is directly relevant to Claudius and a sibling project's memory research.
- **Worth deep dive:** yes
- **Status:** `unclaimed`

---

### Finding: Plandex — Diff-Sandbox Terminal Agent for Large Multi-File Projects
- **Source:** https://github.com/plandex-ai/plandex
- **Relevance:** medium to G1, G2, G3
- **Key insight (1-2 sentences):** Open source Go-based terminal agent handling up to 2M tokens with tree-sitter project maps, featuring a "cumulative diff review sandbox" that keeps AI changes isolated until explicitly applied. The sandbox/staging approach to AI-generated code reduces risk and gives developers control — a design pattern Claudius could adopt for its workflow.
- **Worth deep dive:** no
- **Status:** `unclaimed`

---

### Finding: AGENTS.md — Linux Foundation Standard for Cross-Tool Agent Instructions
- **Source:** https://github.com/agentsmd/agents.md
- **Relevance:** medium to G1, G4, G5
- **Key insight (1-2 sentences):** Now stewarded by the Agentic AI Foundation under the Linux Foundation, AGENTS.md has become the cross-tool standard for agent instructions (used by 60K+ repos), with nested directory-scoped instruction support. Claudius faces a strategic decision: adopt AGENTS.md compatibility for ecosystem integration, or differentiate with a richer proprietary instruction format (or both).
- **Worth deep dive:** no
- **Status:** `unclaimed`

---

<!-- Scout: Multi-Agent Coordination & Memory Systems -->

## Scout: Multi-Agent Coordination & Memory Systems

> Scouted: 2026-03-06

---

### Finding: The 17x Error Trap — Why "Bag of Agents" Architectures Fail in Production
- **Source:** https://towardsdatascience.com/why-your-multi-agent-system-is-failing-escaping-the-17x-error-trap-of-the-bag-of-agents/
- **Relevance:** high to G2, G4, G5
- **Key insight (1-2 sentences):** Unstructured multi-agent systems amplify errors 17x due to cascading failures without coordination topology. The fix is arranging agents into functional planes that form closed-loop error-suppression systems -- most complex MAS decompose into 10 fundamental archetypes. Beyond 4 agents, accuracy saturates without structured topology (the "coordination tax").
- **Worth deep dive:** yes
- **Status:** `unclaimed`

---

### Finding: Anthropic's Context Engineering Playbook — Compaction, Note-Taking, Sub-Agents
- **Source:** https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents
- **Relevance:** high to G2, G4
- **Key insight (1-2 sentences):** Anthropic's definitive guide reframes the problem from "prompt engineering" to "context engineering" -- curating the optimal token set at inference time. Four key patterns: compaction (summarize history at context limits preserving architectural decisions), structured note-taking (persistent notes outside context window reintegrated later), sub-agent architectures (focused agents with clean windows reporting 1-2k token summaries), and just-in-time retrieval (lightweight references loaded dynamically). Claude Code's CLAUDE.md + runtime tools is their reference implementation.
- **Worth deep dive:** yes
- **Status:** `unclaimed`

---

### Finding: Letta V1 — MemGPT Rearchitected: Aligning Agent Loops with Model Capabilities
- **Source:** https://www.letta.com/blog/letta-v1-agent
- **Relevance:** high to G2, G3, G4
- **Key insight (1-2 sentences):** Letta deprecated MemGPT's heartbeat/send_message tool-call-for-everything pattern in favor of native LLM reasoning and direct message generation -- lesson learned: agent architectures must align with what models are optimized for, not force all actions through tool calls. Their tiered memory (core/conversational/archival) plus new Context Repositories with git-based versioning is the most mature open-source stateful agent memory system. Open source at github.com/letta-ai/letta.
- **Worth deep dive:** yes
- **Status:** `unclaimed`

---

### Finding: Mem0 — Universal Memory Layer Beating OpenAI by 26% on Accuracy
- **Source:** https://github.com/mem0ai/mem0
- **Relevance:** high to G3, G4, G5
- **Key insight (1-2 sentences):** Open-source memory layer combining vector-based semantic search with optional graph memory for entity relationships, achieving 26% higher accuracy, 91% lower latency, and 90% token savings vs OpenAI's built-in memory in benchmarks. Hierarchical memory at user/session/agent levels with AWS integration (ElastiCache + Neptune Analytics) signals enterprise readiness. Published research paper at arxiv.org/abs/2504.19413.
- **Worth deep dive:** yes
- **Status:** `unclaimed`

---

### Finding: A2A + MCP — Complementary Protocols Becoming the Standard Plumbing
- **Source:** https://auth0.com/blog/mcp-vs-a2a/
- **Relevance:** high to G1, G2
- **Key insight (1-2 sentences):** MCP handles vertical connections (agent-to-tools/data, 97M+ monthly SDK downloads, donated to Linux Foundation Dec 2025), while A2A handles horizontal connections (agent-to-agent discovery and coordination, 100+ enterprise backers, JSON-RPC 2.0 over HTTPS). NIST launched AI Agent Standards Initiative Feb 2026 -- these are converging into required infrastructure, not optional add-ons.
- **Worth deep dive:** yes
- **Status:** `unclaimed`

---

### Finding: GraphRAG + Graphiti — Knowledge Graphs as the Next Agent Memory Primitive
- **Source:** https://www.falkordb.com/blog/mcp-knowledge-graph-graphiti-falkordb/
- **Relevance:** high to G2, G4, G5
- **Key insight (1-2 sentences):** Graphiti's MCP server converts conversations into persistent knowledge graphs with tenant isolation, backed by FalkorDB. GraphRAG delivers 5x query speed over traditional RAG and 40% infrastructure cost reduction with smaller models; LinkedIn's production deployment cut ticket resolution by 63%. Gartner now classifies knowledge graphs as "Critical Enabler" for GenAI -- graph memory is the leading candidate to replace flat vector stores.
- **Worth deep dive:** yes
- **Status:** `unclaimed`

---

### Finding: 40% Agentic AI Failure Rate — Production Reliability Is the Unsolved Problem
- **Source:** https://www.companyofagents.ai/blog/en/ai-agent-roi-failure-2026-guide
- **Relevance:** high to G4, G5
- **Key insight (1-2 sentences):** Gartner reports 40%+ of agentic AI projects will fail to reach production by 2027; fewer than 1 in 4 orgs have scaled agents to production despite 2/3 experimenting. Key failure modes: 72-80% enterprise RAG underperforms in year one, 51% of enterprise AI failures in 2025 were RAG-related, legal RAG still hallucinates citations 17-33% of the time. The "integration wall" and "pilot purgatory" are the dominant death patterns.
- **Worth deep dive:** yes
- **Status:** `unclaimed`

---

### Finding: Anthropic's Long-Running Agent Harness — Context Rot and Multi-Window Strategies
- **Source:** https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents
- **Relevance:** high to G2, G4, G5
- **Key insight (1-2 sentences):** Anthropic's November 2025 engineering post addresses the core challenge of agents working across many context windows -- "context rot" where transformer accuracy degrades as tokens accumulate. Their approach mirrors human engineering workflows: external note-taking, structured handoffs between context windows, and maintaining only the most relevant working set. This is the theoretical foundation for any serious memory architecture.
- **Worth deep dive:** yes
- **Status:** `unclaimed`

---

### Finding: OpenAI Agents SDK — The "Less Is More" Bet on Agent Primitives
- **Source:** https://openai.github.io/openai-agents-python/
- **Relevance:** medium to G1, G3
- **Key insight (1-2 sentences):** OpenAI replaced experimental Swarm with a production SDK using only three primitives: Agents (LLM + instructions + tools), Handoffs (agent-to-agent delegation modeled as tools), and Guardrails (I/O validation), plus built-in tracing. The deliberate minimalism contrasts with LangGraph/CrewAI complexity -- signals a philosophical split in the market between "framework" and "toolkit" approaches.
- **Worth deep dive:** no
- **Status:** `unclaimed`

---

### Finding: Azure AI Agent Design Patterns — What Enterprise Expects
- **Source:** https://learn.microsoft.com/en-us/azure/architecture/ai-ml/guide/ai-agent-design-patterns
- **Relevance:** medium to G1, G2
- **Key insight (1-2 sentences):** Microsoft's Azure Architecture Center documents production-tested enterprise patterns: hub-and-spoke orchestration, hierarchical supervision, and group chat coordination. Heavy emphasis on governance, observability, and integration with existing infrastructure -- represents the "enterprise establishment" baseline that any serious agent system must meet or exceed.
- **Worth deep dive:** no
- **Status:** `unclaimed`

---

<!-- Scout: CLI Agentic Tools -->

## Scout: CLI Agentic Tools

> Scouted: 2026-03-06

---

### Finding: Aider's Edit Format Architecture — Why LLMs Can't Do Line Numbers
- **Source:** https://aider.chat/docs/more/edit-formats.html
- **Relevance:** high to G2, G4
- **Status:** `unclaimed`
- **Key insight (1-2 sentences):** Aider offers multiple edit formats (search/replace blocks, unified diffs, whole-file rewrites) tuned per model, discovering that LLMs are fundamentally bad at working with source code line numbers. The unified diff format reduced GPT-4 Turbo's "lazy coding" by 3X by treating diff hunks as search/replace operations rather than line-numbered patches.
- **Worth deep dive:** yes

---

### Finding: Aider's Architect Mode — Separating Reasoning from Code Editing
- **Source:** https://aider.chat/2024/09/26/architect.html
- **Relevance:** high to G2, G4
- **Status:** `unclaimed`
- **Key insight (1-2 sentences):** Aider splits coding into an Architect phase (reasoning model describes the solution freely) and an Editor phase (formatting model produces structured edits), because strong reasoning models like o1 often fail to output properly formatted edit instructions. Pairing o1-preview as Architect with DeepSeek or Sonnet as Editor hit 85% benchmark pass rates — far above any solo model.
- **Worth deep dive:** yes

---

### Finding: Claude Code's Agentic Harness — Full Architecture Documentation
- **Source:** https://code.claude.com/docs/en/how-claude-code-works
- **Relevance:** high to G2, G4
- **Status:** `unclaimed`
- **Key insight (1-2 sentences):** Claude Code's official docs reveal a three-phase agentic loop (gather/act/verify) with five tool categories, automatic context compaction (~50% token reduction), subagent delegation with isolated context windows, file-level checkpoints for rollback, and CLAUDE.md as persistent cross-session memory. Sessions are independent (no cross-session history) but support forking and parallel worktrees — the most feature-complete CLI agent architecture documented publicly.
- **Worth deep dive:** yes

---

### Finding: OpenAI Codex CLI — Rust Rewrite with OS-Level Sandboxing and Wire Protocol
- **Source:** https://www.infoq.com/news/2025/06/codex-cli-rust-native-rewrite/
- **Relevance:** high to G2, G3
- **Status:** `unclaimed`
- **Key insight (1-2 sentences):** OpenAI rewrote Codex CLI from TypeScript/Node to Rust for zero-dependency installs, native security (Landlock/seccomp on Linux, Seatbelt on macOS), and GC-free performance, with a queue-based state machine agent loop and a wire protocol enabling multi-language extensibility. The dual-mode architecture (cloud sandboxes for parallel background tasks, local CLI for interactive approval-controlled work) is a unique split no other tool has replicated.
- **Worth deep dive:** yes

---

### Finding: Goose — Block's MCP-Native Open Source Agent Framework (Apache 2.0)
- **Source:** https://github.com/block/goose
- **Relevance:** high to G1, G3
- **Status:** `unclaimed`
- **Key insight (1-2 sentences):** Goose (27K+ stars, Apache 2.0) treats MCP as the primary extension mechanism with 1,700+ available servers, works with any LLM, and runs as both CLI and desktop app. Contributed to the Linux Foundation's Agentic AI Foundation alongside Anthropic's MCP and OpenAI's AGENTS.md — these three standards are converging into the industry baseline for agent interoperability.
- **Worth deep dive:** yes

---

### Finding: Awesome CLI Coding Agents — The Definitive Directory (80+ Tools)
- **Source:** https://github.com/bradAGI/awesome-cli-coding-agents
- **Relevance:** high to G1, G3
- **Status:** `unclaimed`
- **Key insight (1-2 sentences):** Curated directory cataloging 50+ open source agents, 20+ platform agents, 18 session managers/parallel runners (Claude Squad, Superset, Toad), 6 multi-agent orchestrators (claude-flow, gastown, loom), and 12+ infrastructure tools. The emergence of distinct "harness," "orchestrator," and "session manager" categories signals the agentic layer is decomposing into composable concerns — Claudius should decide which layer to own.
- **Worth deep dive:** yes

---

### Finding: Context Engineering Patterns for Coding Agents (Martin Fowler)
- **Source:** https://martinfowler.com/articles/exploring-gen-ai/context-engineering-coding-agents.html
- **Relevance:** high to G2, G5
- **Status:** `unclaimed`
- **Key insight (1-2 sentences):** Fowler's team identifies three context-loading strategies (LLM-decides, human-triggers, deterministic-software-triggers) and warns that context engineering creates "false certainty" since LLM interpretation remains probabilistic. Context auditing tools that show what consumes space are highlighted as an underappreciated differentiator — most tools offer no visibility into how context budget is spent.
- **Worth deep dive:** yes

---

### Finding: Coding Agent Hallucination Spirals — Comparative Failure Modes
- **Source:** https://surgehq.ai/blog/when-coding-agents-spiral-into-693-lines-of-hallucinations
- **Relevance:** high to G4, G5
- **Status:** `unclaimed`
- **Key insight (1-2 sentences):** Surge's analysis shows Gemini spiraled across 39 turns fabricating nonexistent classes and hallucinating terminal outputs, while Claude course-corrected on errors and GPT-5 explicitly flagged missing info. The three failure modes (gap-filling without acknowledgment, no ground-truth verification, doubling down on bad assumptions) suggest agents need built-in self-verification loops as an architectural primitive, not just better prompting.
- **Worth deep dive:** yes

---

### Finding: Feb 2026 Multi-Agent Convergence — Every Major Tool Shipped Parallel Agents Simultaneously
- **Source:** https://www.tembo.io/blog/coding-cli-tools-comparison
- **Relevance:** high to G1, G4
- **Status:** `unclaimed`
- **Key insight (1-2 sentences):** In a two-week window in February 2026, Grok Build (8 agents), Windsurf (5 parallel), Claude Code Agent Teams, Codex CLI (Agents SDK), and Devin (parallel sessions) all shipped multi-agent — the clearest signal that single-agent architectures have hit their ceiling. Claude Code leads with 17M monthly installs (10x runner-up), but the multi-agent orchestration layer is where differentiation is shifting.
- **Worth deep dive:** yes

---

### Finding: The "Lost in the Middle" Problem and Multi-Tier Memory Gap
- **Source:** https://www.getmaxim.ai/articles/context-window-management-strategies-for-long-context-ai-agents-and-chatbots/
- **Relevance:** high to G2, G5
- **Status:** `unclaimed`
- **Key insight (1-2 sentences):** Models suffer 15-30% performance drops for information placed in the middle of long contexts, and current tools rely on simple compaction (summarization) rather than structured memory. The emerging theoretical pattern is multi-tier memory (verbatim recent turns, compressed medium-term summaries, structured long-term facts) but nobody has implemented this well for coding agents — a wide-open architectural gap for Claudius.
- **Worth deep dive:** yes

---

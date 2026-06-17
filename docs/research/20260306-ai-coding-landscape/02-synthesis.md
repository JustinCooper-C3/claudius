# AI Coding Landscape -- Research Synthesis

> **Research Project:** `20260306-ai-coding-landscape`
> **Synthesized:** 2026-03-06
> **Dive Reports:** 6
> **Goals Addressed:** G1-G5

---

## 1. Research Summary

The AI coding agent landscape in early 2026 has converged on a deceptively simple core -- the Think-Act-Observe-Repeat (TAOR) loop -- while diverging dramatically on everything that surrounds it. Six deep-dive reports covering agent loop architecture, multi-agent orchestration, memory and context engineering, IDE-integrated agents, frameworks and protocols, and failure modes reveal a market in a phase transition: every major player has shipped some form of agentic coding capability, but production reliability remains abysmal. Gartner predicts 40%+ of agentic AI projects will be cancelled by 2027. Devin, the most hyped autonomous agent, succeeds on only 15% of real-world tasks. The gap between demo and production is not a model problem -- it is an architecture, coordination, and memory problem.

The competitive field has stratified into three tiers. Full-IDE replacements (Cursor, Windsurf/Zed) dominate the GUI market, with Cursor's "Automations" system representing the most forward-looking event-driven architecture. IDE extensions (Cline at 58.7k stars, Continue.dev at 31.7k stars) prove that open-source plus bring-your-own-key is a viable adoption model. CLI-native agents (Claude Code, Aider, Codex CLI, Goose) compete on developer workflow integration. Meanwhile, orchestration platforms (Factory.ai, CCPM, ComposioHQ, Superset) are emerging as a distinct category focused on coordinating multiple agents rather than improving individual ones. The open-source ecosystem is rich: Aider processes 15 billion tokens per week, OpenHands scores 77.6 on SWE-Bench, and Mem0 has 48.9k stars as a standalone memory layer.

Three architectural patterns have achieved near-consensus: (1) graph-based state machines for orchestration, validated by LangGraph (36.8M monthly PyPI downloads), Mastra, and Pydantic AI; (2) the MCP+A2A two-layer protocol stack for agent-tool and agent-agent communication, now under Linux Foundation governance with 97M+ monthly SDK downloads; and (3) a three-tier memory architecture (working/episodic/semantic) that multiple academic and practitioner sources converge on but no production system has fully implemented. The protocol layer is the most settled -- MCP compliance is non-negotiable for any new entrant.

The single largest finding across all six reports is that **no existing tool combines deep persistent memory, spec-driven task decomposition, multi-agent coordination, built-in observability, and production reliability engineering in a single system**. Each competitor excels in one or two dimensions while leaving the others unaddressed. Claudius has a genuine opportunity to occupy the intersection: a CLI-native agent with memory that learns, specs that coordinate, and reliability that earns trust. The market is chasing autonomy. Claudius should chase reliability, because reliability is the precondition for autonomy.

---

## 2. Recommendations by Goal

### G1: Map the Competitive Landscape

**Recommendation:** Claudius should position as a CLI-first, reliability-oriented coding agent that orchestrates multiple underlying agents rather than competing head-to-head with IDE-native tools.

**Rationale:** The IDE market is a capital-intensive arms race dominated by Cursor (cloud sandboxes, proprietary Tab model, Automations) and Windsurf/Cognition ($250M acquisition, enterprise penetration). Competing there requires IDE infrastructure investment that would divert from Claudius's core strengths. The CLI agent market has fewer serious contenders and no tool combining Claudius's planned capabilities. Superset (the closest orchestration IDE) is macOS-only, creating a platform gap Claudius can fill on Windows and Linux.

**Evidence:**
- IDE-Agents report: Cursor and Windsurf dominate IDE market with $100M+ investments
- IDE-Agents report: Superset is macOS-only (5.2k stars)
- Multi-Agent report: CCPM (7.6k stars, most popular orchestration tool) is shell-script-only, Claude-Code-specific
- Frameworks report: Goose (32.5k stars) validates CLI + MCP-native as viable architecture

**Trade-offs:** CLI-first means sacrificing the visual development experience that IDE agents provide. Some developers will always prefer integrated IDE agents over CLI workflows. The counter-argument: CLI agents integrate with any editor via MCP and terminal, while IDE agents are locked to their environment.

**Confidence:** High. Multiple reports corroborate both the crowding of the IDE market and the openness of the CLI orchestration space.

**Alternatives Considered:**
- Build as an IDE extension (rejected: too crowded, requires VS Code/JetBrains dependency)
- Build as a full IDE replacement (rejected: capital-intensive, not aligned with augmentation thesis)
- Build as a pure library/SDK (rejected: OpenHands already occupies this niche)

---

### G2: Extract Architecture Patterns

**Recommendation:** Build Claudius on a framework-free TypeScript core using graph-based state machine orchestration, MCP-native extensibility, DI-based testability, and a hybrid pipeline-agentic execution model.

**Rationale:** Six architectural patterns have achieved consensus across the research:

1. **The TAOR loop is commodity infrastructure** (~50 lines of core logic). Do not over-invest here. (Agent Loop report, Finding 1/3)
2. **Graph-based state machines** are the winning orchestration primitive, validated by LangGraph (36.8M downloads), Mastra, and Pydantic AI. (Frameworks report, Pattern 1)
3. **MCP is the universal tool interface** with 97M+ monthly SDK downloads. A2A is the companion protocol for agent-to-agent coordination. (Frameworks report, Finding 6/7)
4. **Hybrid pipeline-agentic architecture** (deterministic pre-processing + bounded agentic reasoning) is the only production-proven reliability pattern, validated by CodeRabbit at millions of PRs per month. (Failure Modes report, Source 6)
5. **Two-model orchestration** (architect + editor) produces measurably better results (85% vs. lower single-model scores). (Agent Loop report, Finding 6)
6. **Dependency injection** enables test isolation -- a pattern Claudius's spec-driven workflow demands. (Frameworks report, Finding 5)

**Evidence:**
- Agent Loop report: Every major tool implements the same TAOR loop; competition is in what surrounds it
- Frameworks report: LangGraph, Mastra, Pydantic AI all converge on graph-based state machines
- Frameworks report: AutoGen's fragmentation is a cautionary tale against framework coupling
- Failure Modes report: CodeRabbit's hybrid pipeline-agentic architecture processes millions of PRs/month
- Agent Loop report: Aider's Architect mode achieves 85% pass rate with model pairing

**Trade-offs:** Framework-free means more upfront implementation work compared to building on Mastra. However, Mastra is over-generalized for the coding agent use case (targets general AI applications, not CLI coding assistants), and framework coupling introduces roadmap dependency and commercial pressure risks (see AutoGen's community-fracturing split).

**Confidence:** High. Multiple independent reports converge on the same patterns. Production validation exists for the hybrid pipeline-agentic pattern (CodeRabbit) and graph-based orchestration (LangGraph enterprise adopters).

**Alternatives Considered:**
- Build on Mastra (rejected: over-generalized, VC coupling risk)
- Build on LangGraph (rejected: Python-only, LangChain dependency weight)
- Pure agentic architecture without pipeline stages (rejected: Failure Modes report shows this produces 40-85% failure rates)

---

### G3: Find the Open Source Goldmine

**Recommendation:** Prioritize studying the following repositories, organized by what each teaches Claudius.

**Rationale:** The open-source ecosystem is rich with battle-tested implementations of patterns Claudius needs. Rather than building everything from scratch, studying and selectively borrowing from these projects accelerates development while avoiding their limitations.

| Priority | Repo | Stars | License | What to Study | Key Limitation |
|----------|------|-------|---------|---------------|----------------|
| 1 | [learn-claude-code](https://github.com/shareAI-lab/learn-claude-code) | - | - | Cleanest pedagogical agent loop (12 progressive sessions) | Omits production concerns |
| 2 | [Aider](https://github.com/Aider-AI/aider) | 41.6k | Apache 2.0 | Edit formats, repo mapping, architect mode, git integration | Python-only |
| 3 | [ComposioHQ Agent Orchestrator](https://github.com/ComposioHQ/agent-orchestrator) | - | - | Plugin architecture (8 layers), CI feedback loops, agent-agnostic dispatch | No intelligent task decomposition |
| 4 | [OpenHands](https://github.com/All-Hands-AI/OpenHands) | 68.7k | MIT | Agent SDK design, container sandboxing, SWE-Bench 77.6 | Enterprise license ceiling |
| 5 | [Goose](https://github.com/block/goose) | 32.5k | Apache 2.0 | MCP-native architecture, Rust/TS hybrid, recipe workflows | Rust raises contribution barrier |
| 6 | [Cline](https://github.com/cline/cline) | 58.7k | Apache 2.0 | Agent loop, MCP server generation, subagent pattern, checkpoints | Approval-per-action doesn't scale |
| 7 | [Mem0](https://github.com/mem0ai/mem0) | 48.9k | Apache 2.0 | Memory extraction pipeline, LOCOMO benchmark, pluggable architecture | Not code-aware |
| 8 | [Mastra](https://github.com/mastra-ai/mastra) | 21.8k | Apache 2.0 | TypeScript workflow engine, MCP bidirectional, suspend/resume | Over-generalized for coding |
| 9 | [Codex CLI](https://github.com/openai/codex) | - | - | Rust sandboxing (Landlock/seccomp), wire protocol | Feature parity gaps |
| 10 | [claude-esp](https://github.com/phiat/claude-esp) | - | - | Agent observability TUI, JSONL parsing, fsnotify | Aftermarket bolt-on |
| 11 | [CCPM](https://github.com/automazeio/ccpm) | 7.6k | - | Spec-driven decomposition (PRD -> Epic -> Task), worktree isolation | Shell scripts, Claude-only |
| 12 | [Graphiti](https://github.com/getzep/graphiti) | - | - | Conversation-to-graph extraction, MCP integration | Graph construction is LLM-dependent |
| 13 | [Continue.dev](https://github.com/continuedev/continue) | 31.7k | Apache 2.0 | Modular architecture, model roles, config-as-code | Pivoting toward CI/CD |
| 14 | [Pydantic AI](https://github.com/pydantic/pydantic-ai) | 15.3k | MIT | DI system, durable execution, tool validation | Python-only |
| 15 | [Claude Plugins Official](https://github.com/anthropics/claude-plugins-official) | 9.2k | - | Plugin packaging standard, marketplace architecture | Anthropic-controlled |

**Evidence:** Drawn from all six dive reports. Each repo was identified and assessed within its respective report.

**Trade-offs:** Studying 15 repos is significant time investment. The prioritization above front-loads repos most relevant to Claudius's architecture (agent loops, orchestration, memory) and back-loads repos valuable primarily for reference patterns.

**Confidence:** High. Star counts, license terms, and active development status are verifiable facts.

---

### G4: Identify Strategies and Secret Sauce

**Recommendation:** Four strategies are genuinely working and should inform Claudius's approach. Three are overhyped.

**What's Actually Working:**

1. **Spec-driven task decomposition** -- CCPM reports 89% less context-switching, 75% fewer bugs, and 3x faster delivery using PRD-to-Epic-to-Task decomposition. Devin 2.0's interactive planning addresses the same need. Claudius already has this workflow; the key is extending it into a coordination protocol for multi-agent dispatch. (Multi-Agent report, Findings 3/12)

2. **Architect + Editor model separation** -- Aider's two-model approach achieves 85% pass rates by letting reasoning models think and code models edit. This is measurably superior to single-model approaches and cost-effective as model prices drop. (Agent Loop report, Finding 6)

3. **Hybrid pipeline-agentic execution** -- CodeRabbit processes millions of PRs monthly using deterministic pre-processing (30+ static analyzers) followed by bounded agentic reasoning. This is the only production-proven reliability architecture at scale. (Failure Modes report, Source 6)

4. **Harness engineering** -- Fowler's "humans on the loop" model, where humans invest in the control infrastructure (test suites, linting, constraints) rather than reviewing individual outputs. The harness constrains the agent. The agent recommends harness improvements. This flywheel is the long-term winner. (Failure Modes report, Source 5)

**What's Hype:**

1. **Full autonomy** -- Devin's 15% success rate on real tasks demolishes the "AI software engineer" narrative. The "collaboration paradox" (60% AI use, 0-20% full delegation) means full autonomy is years away. (Failure Modes report, Source 2; Multi-Agent report, Finding 7)

2. **"Just add more agents"** -- Unstructured multi-agent systems experience 17x higher failure rates. Parallelism without coordination topology is worse than single-agent execution. (Multi-Agent report, Finding 1)

3. **Context window as substitute for memory** -- Every tool treats the context window as primary memory, adding compaction as a mitigation. This approach has a hard ceiling: context decay is universal, compaction is lossy, and no amount of window management replaces true persistent memory. (Memory report, Findings 1-4)

**What Differentiates Winners:**

The differentiators are not flashy features but boring infrastructure: edit format reliability (Aider's 5+ formats), context engineering (CodeRabbit's curated pipelines), git-native workflows (Aider's auto-commits), and domain specialization (Factory.ai's Droids using cheaper specialized models that outperform expensive generalists).

**Evidence:** Cited inline above from four dive reports.

**Trade-offs:** Prioritizing reliability and harness engineering over autonomy means Claudius will be less impressive in demos compared to autonomous agents. The bet is that production reliability wins long-term adoption even if it loses short-term buzz.

**Confidence:** High for "what's working" (production metrics exist). Medium for "what's hype" (the hype cycle could shift if models improve dramatically).

---

### G5: Find the Gaps

**Recommendation:** Five gaps identified where no competitor excels. Claudius should own the first three.

**Gap 1: Memory-Native Coding Agent** (Primary differentiator)
No existing tool combines all three memory tiers (working/episodic/semantic) with code-awareness. Claude Code has a 6-layer memory hierarchy but its auto-memory is rudimentary (first 200 lines of MEMORY.md, no semantic retrieval). Mem0 (48.9k stars) is mature but generic -- it treats code as text. Graphiti offers knowledge graphs but lacks code structure understanding. The gap: a memory system that understands AST entities, dependency relationships, test coverage, and git history patterns, organized in a three-tier architecture with hybrid retrieval (vectors for fuzzy search + graphs for structural queries).
- **Evidence:** Memory report (all findings); Agent Loop report, Finding 1 (Claude Code memory is shallow)
- **Confidence:** High. Every report identifies memory as the weakest dimension across competitors.

**Gap 2: Built-In Observability** (Strong differentiator)
No coding agent ships observability as a first-class feature. An entire ecosystem of aftermarket bolt-ons (claude-esp, claude_telemetry, claude-code-otel) exists because developers cannot see agent reasoning, tool selection rationale, or decision chains. Claudius should expose thinking traces, confidence levels, tool call chains, cost attribution, and decision rationale as core features, not optional instrumentation.
- **Evidence:** Failure Modes report, Source 7 (4+ aftermarket observability tools); Agent Loop report, R6 ("Transparent Agent" narrative)
- **Confidence:** High. The existence of multiple independent observability tools proves unmet demand.

**Gap 3: Spec-Driven Multi-Agent Coordination** (Unique positioning)
CCPM proves spec-driven decomposition works (7.6k stars, strong reported metrics). Orchestration tools like ComposioHQ and Superset provide agent-agnostic parallelism. But no tool combines spec-driven task decomposition with topology-aware agent dispatch and closed-loop error suppression. Claudius already has the spec workflow. Extending it to serve as a coordination protocol -- where specs define task boundaries, dependency graphs, merge strategies, and delegation levels -- is a natural evolution that no competitor offers.
- **Evidence:** Multi-Agent report, Findings 1/5/12 (CCPM, ComposioHQ, coordination topology research)
- **Confidence:** High. The gap is clearly visible in the comparison tables across multiple reports.

**Gap 4: Reliability Engineering** (Market positioning)
Every competitor chases autonomy. Almost nobody addresses the hard reliability problems: hallucination spiral prevention, context decay detection, graceful degradation, operational constraint awareness. CodeRabbit's hybrid architecture is the exception, but it operates in code review, not code generation. The "reliability-first" positioning is defensible and grows more valuable as autonomous agents fail at scale (40% cancellation rate per Gartner).
- **Evidence:** Failure Modes report (all sources); Agent Loop report, Pattern 7 ("harness shrinks over time" -- but only if it's reliable first)
- **Confidence:** High. Quantitative failure rates (15% Devin, 40% Gartner, 33% SWE-Bench) make this case.

**Gap 5: Cross-Platform CLI Orchestration** (Tactical advantage)
Superset (most popular orchestration IDE) is macOS-only. CCPM is shell-script-based and Claude-Code-specific. ComposioHQ supports multiple agents but lacks task decomposition intelligence. Claudius, already developing on Windows, can serve developers on Windows and Linux that Superset cannot reach, with agent-agnostic orchestration that CCPM cannot provide.
- **Evidence:** Multi-Agent report, Findings 5/11/12; IDE-Agents report, Finding 7
- **Confidence:** Medium. The platform gap is real but may be temporary as competitors expand platform support.

---

## 3. Cross-Cutting Patterns

These patterns were observed across three or more dive reports, indicating high-confidence industry trends.

### Pattern A: The Agent Loop Is Solved; Everything Around It Is Not
Every report confirms the TAOR loop is commodity infrastructure (~50 lines of code). The competitive battleground is in edit formats (Agent Loop), coordination topology (Multi-Agent), memory architecture (Memory), context engineering (Failure Modes), observability (Failure Modes), and protocol compliance (Frameworks). Claudius should spend zero innovation cycles on the loop itself and all cycles on its surroundings.
- **Reports:** Agent Loop, Multi-Agent, IDE-Agents, Frameworks

### Pattern B: Context Is the Scarce Resource, Not Compute
Context window management is the primary engineering challenge across all tools. Claude Code compacts at ~50%, OpenCode at 95%, Aider uses repo mapping to minimize context, CodeRabbit filters context through learned policies. The "lost in the middle" problem means even large context windows degrade. The emerging solution is a three-tier memory architecture that moves information between tiers based on relevance and recency, treating context like a CPU cache hierarchy.
- **Reports:** Agent Loop, Memory, Failure Modes, IDE-Agents

### Pattern C: MCP Is the TCP/IP of Agent Communication
MCP has achieved critical mass: 97M+ monthly SDK downloads, adopted by Cursor, Cline, Continue.dev, Goose, Claude Code, and GitHub Agentic Workflows. A2A is the companion protocol for agent-to-agent coordination. Both are under Linux Foundation governance. Any new agent that does not speak MCP is dead on arrival.
- **Reports:** Frameworks, IDE-Agents, Agent Loop

### Pattern D: Git Worktrees as the Universal Isolation Primitive
Every tool supporting parallel agent execution uses git worktrees for workspace isolation. This has become the de facto standard, providing branch-level isolation without full repository cloning.
- **Reports:** Multi-Agent (ComposioHQ, CCPM, Superset, Agent Farm), Agent Loop (Claude Code)

### Pattern E: Full Autonomy Fails; Graduated Delegation Wins
Devin's 15% success rate, Gartner's 40% project cancellation prediction, and the "collaboration paradox" (60% AI use, 0-20% full delegation) all point the same direction. The winning model is "humans on the loop" -- humans engineer the harness, agents operate within it. Spec-driven development is a natural expression of this pattern: humans specify and review, agents implement.
- **Reports:** Failure Modes, Multi-Agent, IDE-Agents

### Pattern F: Edit Format Is an Unsolved Problem
Aider's investment in 5+ edit formats, each tuned to specific model families, reveals that reliably getting LLMs to modify existing code is harder than it appears. LLMs struggle with line numbers, different models have different formatting failure modes, and search/replace blocks work better than unified diffs for most models. This is an active area of empirical research.
- **Reports:** Agent Loop, IDE-Agents

### Pattern G: Domain Specialization Beats Generalist Agents
Factory.ai's specialized Droids (Code, Knowledge, Reliability, Product) using cheaper models outperform expensive generalist models. Aider's Architect mode separates reasoning from editing. Roo Code's mode system switches agent capabilities per task type. The pattern: optimize the model, prompt, and tool set for each specific task type rather than using one configuration for everything.
- **Reports:** Multi-Agent, Agent Loop, IDE-Agents

---

## 4. Key Risks and Mitigations

| Risk | Severity | Source | Mitigation |
|------|----------|--------|------------|
| **Hallucination spirals** -- agent generates hundreds of lines of fictional code from incomplete context | Critical | Failure Modes (Source 4: Gemini's 693-line spiral) | Circuit breakers on turn count and diff size; mandatory re-grounding after errors; explicit "I don't know" behavior |
| **Context decay** -- output quality silently degrades as sessions lengthen | High | Failure Modes (Source 1); Memory (Finding 2, "lost in the middle") | Three-tier memory architecture; context health metrics; session-scoped vs. persistent context separation |
| **17x error amplification** -- unstructured multi-agent systems compound errors | High | Multi-Agent (Finding 1) | Topology-aware dispatch; closed-loop error suppression; spec-driven coordination boundaries |
| **Framework coupling** -- building on a VC-backed framework creates roadmap dependency | Medium | Frameworks (Finding 3: AutoGen fragmentation) | Framework-free core; adopt patterns, not dependencies |
| **Protocol evolution** -- MCP and A2A are still evolving under Linux Foundation | Medium | Frameworks (Finding 6/7) | Abstraction layer between Claudius internals and protocol implementations |
| **Memory poisoning** -- persistent memory stores incorrect or sensitive information | Medium | Memory (Finding 1: trustworthiness frontier) | Confidence scoring; contradiction detection; human-in-the-loop correction; audit trails |
| **The autonomy trap** -- agent spends hours on impossible tasks without escalating | High | Failure Modes (Source 2: Devin wasted days) | Confidence thresholds; time-budget limits; explicit "I'm stuck" behavior; graduated delegation levels |
| **Prompt rot** -- accumulated configs degrade agent performance over time | Medium | Failure Modes (Source 1); Memory (Finding 9) | Context hygiene tooling; periodic pruning; context health monitoring |
| **"Harness shrinks over time" thesis** -- heavy harness investment becomes a depreciating asset as models improve | Medium | Agent Loop (Pattern 7) | Design harness for progressive dismantlement; each layer should be independently removable |
| **Platform fragmentation** -- sandboxing requires platform-specific implementations | Medium | Agent Loop (Finding 4: Codex per-OS sandboxing); IDE-Agents (Cursor WSL2) | Start with container-based sandboxing (portable); add OS-level optimizations later |

---

## 5. Development Phases

### Phase 1: Foundation (Weeks 1-6)
Build the core that everything else depends on.

| Component | Rationale | Key Sources |
|-----------|-----------|-------------|
| TAOR agent loop with tool dispatch | Commodity infrastructure, but the foundation. ~50 lines of core logic. | Agent Loop (Finding 1/3) |
| MCP client + server support | Non-negotiable protocol compliance. Must consume and expose MCP interfaces. | Frameworks (Finding 6/7); IDE-Agents (Pattern P3) |
| Graph-based workflow state machine | Orchestration primitive for spec-driven workflow. Nodes for spec phases, edges for transitions. | Frameworks (Finding 1/4/5) |
| Basic edit format system | Start with search/replace blocks (most reliable per Aider's research), add formats later. | Agent Loop (Finding 5) |
| Git integration + worktree support | Foundation for parallel agent execution and undo/redo. | Multi-Agent (Pattern 1); Agent Loop (Finding 7) |
| DI-based architecture | Testability from day one. Tool registration via DI tokens. | Frameworks (Finding 5); CLAUDE.md conventions |

### Phase 2: Reliability (Weeks 7-12)
Make it trustworthy before making it powerful.

| Component | Rationale | Key Sources |
|-----------|-----------|-------------|
| Circuit breakers (turn count, diff size) | Prevent hallucination spirals. The #1 production failure mode. | Failure Modes (Source 4) |
| Mandatory re-grounding after errors | Force context re-read when things go wrong. Prevents assumption stacking. | Failure Modes (Source 4) |
| Built-in observability (thinking traces, tool call logs, cost tracking) | No competitor has this built-in. Immediate differentiator. | Failure Modes (Source 7); Agent Loop (R6) |
| Context compaction with health metrics | Prevent context decay. Expose compaction events to user. | Agent Loop (Finding 1/2); Memory (Finding 4) |
| Sandboxed execution (container-based) | Portable isolation for code execution and tool invocation. | Agent Loop (Finding 4/8); Failure Modes (Source 6) |
| Hybrid pipeline-agentic execution | Deterministic pre-processing (lint, type-check, AST) before agentic reasoning. | Failure Modes (Source 6) |

### Phase 3: Intelligence (Weeks 13-20)
Layer on the differentiating capabilities.

| Component | Rationale | Key Sources |
|-----------|-----------|-------------|
| Three-tier memory (working/episodic/semantic) | Primary differentiator. No competitor has this. | Memory (all findings) |
| Code-aware semantic memory (AST entities, dependency graphs) | Makes memory meaningful for coding, not just text storage. | Memory (R3) |
| Architect + Editor model separation | Measurable quality improvement (85% pass rate). | Agent Loop (Finding 6) |
| Multi-agent dispatch with worktree isolation | Parallel execution with coordination. | Multi-Agent (Findings 4/5) |
| Spec-driven coordination protocol | Specs define task boundaries, dependencies, and delegation levels. | Multi-Agent (R1/R4) |
| Closed-loop error suppression (CI -> agent retry) | Prevent 17x error amplification. | Multi-Agent (R2, Finding 1) |

### Phase 4: Ecosystem (Weeks 21-28)
Integrate with the world.

| Component | Rationale | Key Sources |
|-----------|-----------|-------------|
| Anthropic plugin format packaging | Distribution through Claude Code marketplace. | Frameworks (Finding 9) |
| A2A protocol support | Agent-to-agent coordination standard. | Frameworks (Finding 6/7) |
| Project-context-aware skill loading | Auto-detect tech stack, provision relevant capabilities. | Frameworks (Finding 10) |
| GitHub Agentic Workflows integration | Operate as agent engine within GitHub Actions. | Frameworks (Finding 11) |
| Event-driven triggers (webhooks, issue events, PR events) | Reactive automation following Cursor's Automations model. | IDE-Agents (Finding 1) |
| Agent-agnostic orchestration (support Claude Code, Codex, Aider, Gemini CLI) | Orchestrate any CLI agent, not just internal agents. | Multi-Agent (R3, Finding 5) |

---

## 6. Open Decisions

These decisions require human judgment. The research informs options and trade-offs but does not make the choice.

### Decision 1: Framework or Framework-Free?

**Options:**
- **(A) Build on Mastra** -- TypeScript-first framework with graph workflows, MCP support, suspend/resume. Accelerates initial development. Risk: VC coupling, over-generalized abstractions, roadmap dependency.
- **(B) Framework-free** -- Build custom TypeScript core adopting patterns from LangGraph, Mastra, and Pydantic AI without framework dependencies. More upfront work. Maximum architectural control.
- **(C) Hybrid** -- Use Mastra's workflow engine (`@mastra/core`) as a library while building everything else custom. Middle ground.

**Research Leaning:** Option B. AutoGen's fragmentation (Frameworks report, Finding 3) is a cautionary tale. Goose validates the framework-free approach (32.5k stars, MCP-native Rust/TS). Mastra's abstractions are web-application-oriented, not coding-agent-oriented.

### Decision 2: Plugin-First or Standalone-First?

**Options:**
- **(A) Build as a collection of Claude Code plugins** -- Maximum ecosystem compatibility, distribution through Anthropic marketplace, but architectural constraints of the plugin format.
- **(B) Build as standalone with plugin export** -- Full architectural freedom, then package features as plugins for ecosystem distribution.

**Research Leaning:** Option B. The plugin format (plugin.json + .mcp.json + commands/ + agents/ + skills/) is a packaging standard, not an architecture. Claudius's memory system and orchestration engine exceed what the plugin model can express. Ship as standalone, export capabilities as plugins.

### Decision 3: Memory Storage Backend?

**Options:**
- **(A) SQLite + vector embeddings** for episodic memory, embedded graph DB (Kuzu) for semantic memory. Fully local, zero external dependencies.
- **(B) Mem0 integration** for memory extraction pipeline, FalkorDB for graph storage. Leverages existing infrastructure but adds external dependencies.
- **(C) Custom implementation** -- Build memory extraction, storage, and retrieval from scratch optimized for coding workflows.

**Research Leaning:** Option A for initial implementation. SQLite is battle-tested and portable. Kuzu is an embedded graph database that avoids server dependencies. Mem0's extraction pipeline design is worth studying but its general-purpose nature (not code-aware) limits direct reuse.

### Decision 4: Sandboxing Strategy?

**Options:**
- **(A) Container-based (Docker)** -- Portable, familiar to developers, heavier overhead.
- **(B) OS-level (Landlock/seccomp on Linux, Seatbelt on macOS, WSL2 on Windows)** -- Fine-grained, low overhead, platform-specific code.
- **(C) Permission-based trust** -- Lightest weight, least secure. What Claude Code does today.
- **(D) Hybrid** -- Container-based by default, OS-level optimizations where available, permission escalation for trusted operations.

**Research Leaning:** Option D. Codex's OS-level sandboxing is the gold standard for security (Agent Loop, Finding 4) but platform-specific. Docker is portable but heavy. Start with containers for portability, layer on OS-level optimizations as the platform matures.

### Decision 5: How Much Autonomy by Default?

**Options:**
- **(A) Conservative (Cline model)** -- Approve every file change and command. Maximum safety, maximum friction.
- **(B) Moderate (Claude Code model)** -- Permission tiers with trust escalation per session. Balanced.
- **(C) Autonomous (Cursor model)** -- Sandboxed execution with post-hoc review. Maximum speed, requires robust sandboxing.
- **(D) Graduated per-task** -- Delegation level encoded in spec task definitions. Conservative for novel tasks, autonomous for routine tasks.

**Research Leaning:** Option D. The Anthropic report's "collaboration paradox" (60% AI use, 0-20% full delegation) and Devin's 15% success rate both argue against uniform autonomy. Spec-driven workflows provide a natural hook for per-task delegation levels: the spec encodes how much trust each task deserves.

### Decision 6: Single-Agent or Multi-Agent MVP?

**Options:**
- **(A) Single-agent MVP** -- Focus Phase 1-2 on making one agent excellent. Add multi-agent in Phase 3.
- **(B) Multi-agent from the start** -- Build orchestration into the core architecture from day one, even if initially running single agents.

**Research Leaning:** Option B for architecture, Option A for shipped features. The graph-based state machine should be designed to support multiple agents from day one (the orchestration primitive is the same whether running one or many agents). But the MVP should ship with a single-agent experience and add parallel dispatch in Phase 3.

---

## 7. Source Index

| Dive Report | Key Contributions to Synthesis |
|-------------|-------------------------------|
| **Agent Loop Architecture** | TAOR loop as commodity (Pattern A); Claude Code 3-layer architecture and 6-layer memory; edit format problem (Pattern F); architect+editor model separation; sandbox bifurcation; "harness shrinks over time" thesis; learn-claude-code as pedagogical reference |
| **Multi-Agent Orchestration** | 17x error trap for unstructured agents; git worktree isolation standard (Pattern D); spec-driven decomposition (CCPM); closed-loop error suppression; domain specialization (Pattern G); Ralph fresh-context pattern; collaboration paradox (60/20 gap); graduated delegation |
| **Memory & Context Engineering** | Three-tier memory architecture (working/episodic/semantic); "lost in the middle" problem; Anthropic's context rot admission; Mem0 as memory layer (+26% over OpenAI); Graphiti knowledge graphs; context engineering vs. true memory distinction; code-aware memory gap (Gap 1) |
| **IDE-Integrated Agents** | Cursor Automations (event-driven orchestration); Windsurf/Cognition $250M acquisition; Cline 58.7k stars (open source validation); Zed's "automate typing not thinking" philosophy; MCP convergence (Pattern C); memory as next frontier (Gap 1); CLI-first positioning rationale |
| **Frameworks & Protocols** | LangGraph graph-based state machines (36.8M downloads); MCP+A2A two-layer protocol stack (Pattern C); Mastra as TypeScript option; AutoGen fragmentation cautionary tale; Anthropic plugin marketplace; GitHub Agentic Workflows; Mother MCP auto-provisioning concept |
| **Failure Modes & Reliability** | 15% Devin success rate; 40% Gartner cancellation prediction; 693-line hallucination spiral; hybrid pipeline-agentic architecture (CodeRabbit); harness engineering (Fowler); observability gap (Gap 2); reliability checklist (P0/P1/P2); failure-mode taxonomy (20 modes across 5 categories) |

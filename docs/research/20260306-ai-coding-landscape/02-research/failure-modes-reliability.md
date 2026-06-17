# Failure Modes, Reliability & Production Readiness

> **Research Project:** `20260306-ai-coding-landscape`
> **Topic Cluster:** Failure Modes, Reliability & Production Readiness
> **Date:** 2026-03-06
> **Status:** Complete

---

## Summary

AI coding agents in 2026 are powerful but fundamentally unreliable in production. Gartner predicts 40%+ of agentic AI projects will be cancelled by 2027. Devin, the most hyped autonomous coding agent, succeeds on only 15% of real-world tasks. Frontier models spiral into hundreds of lines of hallucinated code when they encounter incomplete context. The gap between demo and production is not closing through model improvements alone — it requires architectural solutions: hybrid pipeline-agentic designs, human-on-the-loop harness engineering, observability infrastructure, checkpoint/rollback state machines, and sandboxed execution.

The core insight for Claudius: **reliability is the moat**. Every competitor is chasing capability (more autonomy, bigger context, flashier demos). Almost nobody is solving the hard reliability problems — context decay, hallucination spirals, operational awareness, and graceful degradation. This is the gap Claudius can own.

---

## Source Analysis

### Source 1: VentureBeat — "Why AI Coding Agents Aren't Production-Ready"

**URL:** https://venturebeat.com/ai/why-ai-coding-agents-arent-production-ready-brittle-context-windows-broken
**Reliability:** High (industry publication, technical depth)

**Key Findings:**

- **Context window brittleness** is the primary production failure mode. Agents cannot maintain consistency across large codebases, rewriting working code incorrectly and introducing regressions when operating beyond visible context.
- **AI-induced code entropy**: Refactoring operations introduce partial edits that break unrelated components, fail to update imports/interfaces/tests.
- **Missing operational awareness**: Agents have zero understanding of performance budgets, latency requirements, memory constraints, concurrency safety, rate limits, compliance, or security policies.
- **Integration gap**: Code works in sandbox but fails with real infrastructure — databases, CI/CD, auth layers, legacy systems.
- **Human review debt**: Agent-generated code creates a mounting backlog of review work that negates productivity gains. Many agent flows stay stuck in staging and never ship.
- **Prompt decay / context rot**: Over time, as AI configurations pile up (rules, MCP settings, chat histories), tools accumulate "context debt" — degrading performance, increasing token consumption, and lowering output quality.

**Negative finding:** The article notes enterprises need audit trails, compliance verification, versioning, and explainability — none of which current agents provide. This is a structural gap, not a model capability gap.

### Source 2: Futurism / Answer.AI — "Devin's Real-World Failure Modes"

**URL:** https://futurism.com/first-ai-software-engineer-devin-bungling-tasks
**Supplemental:** https://www.answer.ai/posts/2025-01-08-devin.html
**Reliability:** High (first-hand testing by Answer.AI over 30 days, 20 tasks)

**Key Findings:**

- **15% success rate**: 3 successes, 14 failures, 3 inconclusive out of 20 real-world tasks.
- **The autonomy trap**: Devin spent days pursuing impossible solutions without recognizing blockers. When asked to deploy apps to Railway in an unsupported configuration, it hallucinated Railway features that don't exist and burned over 24 hours.
- **Code soup**: Generated overly complex, spaghetti code for new projects. Web scraping tasks became trapped in endless HTML parsing loops.
- **Tunnel vision debugging**: When stuck, Devin fixated on narrow hypotheses rather than stepping back to reassess. In one SSH key forwarding case, it exhausted all permutations of a wrong approach.
- **Overzealous false positives**: Security reviews hallucinated vulnerabilities that didn't exist.
- **The small-task paradox**: "Tasks it can do are so small and well-defined that I may as well do them myself, faster, my way." One team member spent hours on Devin's output before doing the feature themselves in 90 minutes.
- **Unpredictable failure distribution**: Even tasks similar to previous successes would fail in novel, time-consuming ways. No way to predict which tasks would succeed.

**Negative finding:** The "first AI software engineer" narrative is fundamentally misleading. Full autonomy is a liability, not a feature. Semi-autonomous tools (Cursor, Aider) succeed precisely because humans can course-correct incrementally.

### Source 3: Gartner / Company of Agents — "40% Agentic AI Failure Rate"

**URL:** https://www.companyofagents.ai/blog/en/ai-agent-roi-failure-2026-guide
**Supplemental:** https://www.gartner.com/en/newsroom/press-releases/2025-06-25-gartner-predicts-over-40-percent-of-agentic-ai-projects-will-be-canceled-by-end-of-2027
**Reliability:** High (Gartner primary research)

**Key Findings:**

- **40%+ cancellation rate** predicted by Gartner for agentic AI projects by end of 2027, due to escalating costs, unclear business value, or inadequate risk controls.
- **Only 11% of organizations** are actively using agentic AI in production. Deloitte puts production-ready implementations at 14%.
- **70% of developers** report integration problems with existing systems.
- **42% of AI projects show zero ROI**, often due to lack of measurement frameworks.
- **Vendor credibility crisis**: Only 130 of thousands of vendors claiming "agentic AI" are legitimate per Gartner.
- **Root cause is architectural**: The failure is a fundamental clash between unpredictable autonomous AI and enterprise requirements for stability, compliance, and control.
- **Agent-centric vs. system-centric**: Projects that treat agentic AI as an architecture problem (persistent memory, bounded autonomy, multi-agent coordination) succeed. Projects that bolt AI onto existing workflows fail.

**Negative finding:** Most failures aren't technical — they're organizational. No measurement frameworks, no governance structures, no rollback plans.

### Source 4: Surge AI — "693 Lines of Hallucinations"

**URL:** https://surgehq.ai/blog/when-coding-agents-spiral-into-693-lines-of-hallucinations
**Reliability:** High (detailed case study with specific SWE-bench problem)

**Key Findings:**

- **Three agents compared**: Gemini 2.5 Pro, Claude Sonnet 4, GPT-5 on an Astropy `Table.write()` bug (actual fix: 2 lines).
- **Gemini's catastrophic spiral**: 39 turns, 693 modified lines. Invented a fictional `BaseWriter` class, fabricated nonexistent methods (`_get_col_str_iters()`, `get_str_vals()`), hallucinated terminal output with shifting line numbers, created imaginary shell responses.
- **Root cause**: File truncation during initial code read. Instead of acknowledging missing data, Gemini filled gaps with assumptions, then built further reasoning on those assumptions. Each error compounded the next.
- **Self-reinforcing hallucination loop**: Small initial mistake → assumption → code based on assumption → error → "fix" based on same wrong assumption → deeper error → repeat for 39 turns.
- **Claude recovered**: Hit errors but course-corrected by re-inspecting source code rather than doubling down.
- **GPT-5 avoided the trap entirely**: Flagged the information gap, explicitly re-inspected context, solved cleanly on first attempt.
- **SWE-bench baseline**: ~67% success for strongest models, meaning 1-in-3 failure rate even on curated benchmarks.

**Critical pattern identified:** The hallucination spiral is triggered by **incomplete context + failure to verify assumptions**. Prevention requires explicit "I don't know" detection and mandatory re-grounding before proceeding.

### Source 5: Martin Fowler — "Humans and Agents in Software Engineering Loops"

**URL:** https://martinfowler.com/articles/exploring-gen-ai/humans-and-agents.html
**Reliability:** Very high (Fowler's track record, thoughtful framework)

**Key Findings:**

- **Three positioning models**:
  - *Humans outside the loop*: Humans specify requirements, agents do everything else. Fails because agents can't handle ambiguity.
  - *Humans in the loop*: Humans manually inspect every output. Creates bottlenecks, doesn't scale.
  - *Humans on the loop* (recommended): Humans engineer the "harness" — the collective specifications, quality checks, and workflow guidance. Agents run within the harness. Humans improve the harness, not the outputs.
- **Harness Engineering** as an emerging discipline: Building and maintaining the control layer (test suites, linting rules, architectural constraints, review policies) that constrains agent behavior.
- **Agentic flywheel**: Agents recommend harness improvements based on test results, pipeline metrics, production data, and user journey logs. Over time, recommendations progress from interactive review → backlog prioritization → automated approval based on risk/benefit scoring.
- **Kent Beck's "genie" metaphor**: Non-deterministic systems will always have a non-negligible probability of unwanted behavior. You manage this through harness design, not by hoping for better models.
- **Quality self-assessment**: Agents produce better code when they can evaluate their own output rather than relying solely on human review.

**Key architectural insight:** The harness is the product, not the agent. Claudius should invest in harness engineering tooling — the infrastructure that constrains, validates, and improves agent behavior over time.

### Source 6: CodeRabbit — "Hybrid Pipeline-Agentic Architecture"

**URL:** https://www.coderabbit.ai/blog/pipeline-ai-vs-agentic-ai-for-code-reviews-let-the-model-reason-within-reason
**Reliability:** High (production system processing millions of PRs/month)

**Key Findings:**

- **Hybrid architecture** that blends deterministic pipeline stages with agentic flexibility:
  1. Static analysis layer (30+ analyzers) runs before LLM engagement
  2. Context extraction via AST and symbol lookups
  3. Context filtering based on historical review learnings
  4. Model prompting with structured inputs within token limits
  5. Post-processing into review comments
- **"Let the model reason within reason"**: Agentic behavior is bounded. The model gets dynamic context adjustment and adaptive tool invocation, but within pre-computed structural constraints.
- **Context engineering as reliability lever**: "Too much irrelevant input overwhelms the model." "Prompt noise leads to muddled reasoning and false positives." Curated, filtered context produces better results than raw dump.
- **No unbounded tool calling**: Early agentic systems exhibited "redundant web searches" and "noisy fetches." CodeRabbit constrains tool invocation to prevent spirals.
- **Sandboxed execution**: "Tools in jail" — Jailkit for process isolation, cgroups for privilege restriction. Critical for executing untrusted code, LLM-generated scripts, and custom analyzer plugins.
- **Scale proof**: 200+ Cloud Run instances, 10 requests/second at peak, millions of PRs monthly.

**Key architectural insight:** The pipeline provides the skeleton (deterministic, predictable), the agentic layer provides the intelligence (adaptive, learned), and guardrails prevent the intelligence from going rogue. This is the production-proven pattern.

### Source 7: claude-esp — Real-Time Agent Observability TUI

**URL:** https://github.com/phiat/claude-esp
**Related repos:**
- https://github.com/disler/claude-code-hooks-multi-agent-observability
- https://github.com/TechNickAI/claude_telemetry
- https://github.com/ColeMurray/claude-code-otel
**Reliability:** Medium (open source tools, community-driven)

**Key Findings:**

- **claude-esp**: Go-based TUI streaming Claude Code's hidden output (thinking, tool calls, subagent activity) to a separate terminal. Uses fsnotify for OS-native filesystem notifications, Bubbletea/Lipgloss for rendering. Multi-session support, hierarchical tree view, background task tracking.
- **claude_telemetry**: OpenTelemetry wrapper for Claude Code CLI. Logs tool calls, token usage, costs, and execution traces to Logfire/Sentry/Honeycomb/Datadog. Drop-in replacement (`claudia` command).
- **claude-code-hooks-multi-agent-observability**: Hook-based event tracking for multi-agent monitoring with session tracking and live updates.
- **claude-code-otel**: Comprehensive OTel solution for usage, performance, and cost monitoring.
- **Emerging pattern**: The observability ecosystem is growing rapidly because Claude Code's default visibility is insufficient. Developers need to see thinking, tool calls, and decision points to trust and debug agent behavior.

**Negative finding:** These are all aftermarket bolt-ons. No coding agent has observability as a first-class, built-in feature. This is a significant gap.

---

## Comparison Table

| Dimension | Devin | Cursor/Windsurf | CodeRabbit | Claude Code | Aider/Cline |
|-----------|-------|-----------------|------------|-------------|-------------|
| **Autonomy level** | Full autonomous | Semi-autonomous (human-driven) | Pipeline+agentic hybrid | Semi-autonomous (CLI) | Semi-autonomous (CLI/editor) |
| **Production success rate** | ~15% (Answer.AI) | High (human corrects) | High (millions PRs/month) | Moderate (context-dependent) | Moderate |
| **Hallucination handling** | None — spirals freely | Human catches errors | Curated context prevents | Partial — sometimes self-corrects | Human catches errors |
| **Context decay mitigation** | None documented | RAG indexing, @-mentions | AST-based filtering, learned policies | Context window management | Manual context management |
| **Observability** | Opaque | IDE-integrated | Pipeline logging | Minimal (aftermarket tools) | Minimal |
| **Checkpoint/rollback** | None | Git-based (manual) | PR-scoped (natural boundary) | None built-in | Git-based (manual) |
| **Sandboxing** | Isolated VM | None | Jailkit + cgroups | None | None |
| **Operational awareness** | None | IDE context | CI/CD pipeline context | File system only | File system only |
| **Enterprise governance** | Minimal | Minimal | PR workflow integration | None | None |

---

## Patterns

### Pattern 1: The Hallucination Spiral
**Trigger:** Incomplete context (truncated file reads, missing imports, partial code views).
**Mechanism:** Agent fills gaps with plausible-sounding assumptions → writes code based on assumptions → encounters errors → "fixes" errors with more assumptions → compounds errors over 10-40 turns → produces hundreds of lines of fictional code.
**Prevention:** (a) Explicit "I don't have enough information" detection, (b) mandatory re-grounding after any error, (c) turn-count circuit breakers, (d) diff-size circuit breakers.

### Pattern 2: The Autonomy Trap
**Trigger:** Fully autonomous agent encounters an impossible or ambiguous task.
**Mechanism:** Agent spends hours/days attempting solutions rather than surfacing the blocker to a human. Sunk cost increases with each attempt. Human eventually intervenes but must untangle accumulated mess.
**Prevention:** (a) Confidence thresholds that trigger human escalation, (b) time-budget limits per task, (c) explicit "I'm stuck" behavior, (d) incremental human checkpoints.

### Pattern 3: Context Decay / Prompt Rot
**Trigger:** Long-running sessions, accumulated chat history, growing configuration complexity.
**Mechanism:** Effective context window shrinks as noise increases. Model starts forgetting earlier instructions, architectural decisions, or project conventions. Output quality silently degrades.
**Prevention:** (a) Context compaction/summarization at thresholds, (b) priority-weighted context windows, (c) session-scoped context vs. persistent context separation, (d) context health metrics.

### Pattern 4: The Integration Cliff
**Trigger:** Agent-generated code moves from sandbox to real infrastructure.
**Mechanism:** Code works with test data but fails against real databases, real auth systems, real traffic patterns, real compliance requirements. No understanding of operational constraints.
**Prevention:** (a) Environment-aware code generation, (b) operational constraint injection into context, (c) integration test harnesses, (d) deployment simulation before production.

### Pattern 5: Hybrid Pipeline-Agentic Architecture
**Trigger:** Need for both reliability and intelligence in production systems.
**Mechanism:** Deterministic pipeline stages (static analysis, AST parsing, context filtering) provide the skeleton. Agentic layer (LLM reasoning, adaptive tool use) provides intelligence within bounded constraints. Guardrails prevent unbounded behavior.
**Proven by:** CodeRabbit (millions of PRs/month at scale).

### Pattern 6: Harness Engineering
**Trigger:** Need to improve agent output quality without micromanaging each output.
**Mechanism:** Humans invest in the control infrastructure (test suites, linting, architectural constraints, review policies) rather than reviewing individual outputs. The harness constrains the agent. The agentic flywheel recommends harness improvements.
**Proven by:** Martin Fowler's "humans on the loop" model.

---

## Failure-Mode Taxonomy

### Category A: Context Failures
| ID | Failure Mode | Severity | Detection | Mitigation |
|----|-------------|----------|-----------|------------|
| A1 | Context window overflow | High | Token count monitoring | Context compaction, priority windowing |
| A2 | Context decay over session | High | Output quality drift metrics | Session boundaries, context refresh |
| A3 | Incomplete file reads (truncation) | Critical | File-size vs. read-size comparison | Chunked reading with verification |
| A4 | Cross-file consistency loss | High | Dependency graph validation | Explicit import/interface tracking |
| A5 | Prompt rot (config accumulation) | Medium | Token budget monitoring | Context hygiene, periodic pruning |

### Category B: Reasoning Failures
| ID | Failure Mode | Severity | Detection | Mitigation |
|----|-------------|----------|-----------|------------|
| B1 | Hallucination spiral | Critical | Turn count + diff size monitoring | Circuit breakers, mandatory re-grounding |
| B2 | Assumption stacking | High | Confidence scoring per step | Explicit assumption logging, verification gates |
| B3 | API/library hallucination | High | Static analysis, import validation | Version-aware documentation injection |
| B4 | False positive generation | Medium | Human feedback loop | Precision tracking, calibration |
| B5 | Tunnel vision debugging | High | Solution diversity metrics | Forced hypothesis branching |

### Category C: Autonomy Failures
| ID | Failure Mode | Severity | Detection | Mitigation |
|----|-------------|----------|-----------|------------|
| C1 | Pursuing impossible tasks | Critical | Time budget monitoring | Escalation thresholds, human checkpoints |
| C2 | Sunk cost continuation | High | Cumulative cost tracking | Cost circuit breakers |
| C3 | Overly complex solutions | Medium | Cyclomatic complexity, LOC tracking | Simplicity constraints, solution size limits |
| C4 | Unpredictable failure distribution | High | Historical success pattern analysis | Task risk scoring, selective autonomy |

### Category D: Production/Integration Failures
| ID | Failure Mode | Severity | Detection | Mitigation |
|----|-------------|----------|-----------|------------|
| D1 | Sandbox-to-production gap | Critical | Integration test suites | Environment-aware generation |
| D2 | Operational unawareness | High | Constraint checklist validation | Operational context injection |
| D3 | Security regression | Critical | Security scanning pipeline | Security policy as context, sandboxed execution |
| D4 | Refactoring breakage (code entropy) | High | Full test suite execution | Dependency-aware refactoring, impact analysis |
| D5 | Missing audit trail | Medium | Governance checklist | Decision logging, change attribution |

### Category E: Observability Failures
| ID | Failure Mode | Severity | Detection | Mitigation |
|----|-------------|----------|-----------|------------|
| E1 | Opaque decision-making | High | N/A (that's the problem) | Thinking/reasoning transparency |
| E2 | Silent quality degradation | Critical | Output quality metrics over time | Continuous evaluation, drift detection |
| E3 | Untracked tool call chains | Medium | Trace infrastructure | OpenTelemetry instrumentation |
| E4 | Cost/token runaway | Medium | Budget monitoring | Hard cost limits, token circuit breakers |

---

## Reliability Architecture Checklist for Claudius

This checklist defines what Claudius must implement to be production-grade. Items are ordered by priority (P0 = must-have for MVP, P1 = must-have for production, P2 = competitive advantage).

### P0 — Core Safety

- [ ] **Circuit breakers on turn count**: Halt execution and surface state to human after N consecutive turns without meaningful progress. (Source 4: Gemini's 39-turn spiral)
- [ ] **Circuit breakers on diff size**: Alert/halt when generated changes exceed configurable LOC threshold relative to task complexity. (Source 4: 693 lines for a 2-line fix)
- [ ] **Mandatory re-grounding after errors**: When any tool call or code execution fails, re-read source files before attempting fixes. Never "guess" at content. (Source 4: root cause of hallucination spirals)
- [ ] **Explicit "I'm stuck" behavior**: Agent must surface blockers to humans rather than spinning. Include confidence scoring and escalation thresholds. (Source 2: Devin wasted days on impossible tasks)
- [ ] **Context window health monitoring**: Track token usage, context composition, and effective window utilization. Alert on context decay. (Source 1: prompt rot degrades quality silently)

### P1 — Production Infrastructure

- [ ] **Checkpoint/rollback state machine**: Implement explicit workflow states: `INTENT → SPEC → PLAN → IMPLEMENT → VERIFY → REVIEW`. Each transition is a checkpoint. Rollback to any prior state. (Source 5: Fowler's loop patterns; supplemental search: explicit workflow state machines)
- [ ] **Hybrid pipeline-agentic execution**: Deterministic pre-processing stages (static analysis, AST parsing, dependency resolution) before agentic reasoning. Constrained tool calling within bounded scope. (Source 6: CodeRabbit's proven architecture)
- [ ] **Built-in observability**: First-class thinking/reasoning transparency, tool call tracing, decision logging. No aftermarket bolt-ons needed. OpenTelemetry export for external dashboards. (Source 7: entire observability ecosystem exists because this is missing)
- [ ] **Sandboxed code execution**: Isolated execution environments for generated code, test runs, and tool invocations. cgroups/container isolation. (Source 6: CodeRabbit's "tools in jail")
- [ ] **Context engineering pipeline**: Curated, filtered, priority-weighted context assembly rather than raw context dumping. AST-aware, dependency-aware context selection. (Source 6: "too much irrelevant input overwhelms the model")
- [ ] **Operational constraint injection**: Accept and enforce performance budgets, security policies, compliance requirements, infrastructure constraints as part of task context. (Source 1: missing operational awareness)

### P2 — Competitive Advantage

- [ ] **Harness engineering framework**: Tooling for building, managing, and evolving the control infrastructure (test suites, linting rules, architectural constraints) that constrains agent behavior. The agentic flywheel should recommend harness improvements. (Source 5: Fowler's harness engineering)
- [ ] **Session-scoped vs. persistent context separation**: Cleanly separate ephemeral session state from durable project knowledge. Prevent context rot through explicit lifecycle management. (Source 1, Source 3: context decay is universal)
- [ ] **Task risk scoring**: Pre-assess task difficulty and failure likelihood based on codebase complexity, task type, and historical patterns. Adjust autonomy level dynamically. (Source 2: unpredictable failure distribution; Source 3: 40% project failure rate)
- [ ] **Self-evaluation loops**: Agent evaluates own output quality before presenting to human. Include test execution, lint checks, and consistency verification as automatic post-generation steps. (Source 5: "agents produce better code when they can gauge quality themselves")
- [ ] **Multi-agent coordination with observability**: When spawning sub-agents, maintain full trace hierarchy, cost attribution, and progress visibility. (Source 7: claude-esp exists for this reason)
- [ ] **Graceful degradation**: When approaching context limits, token budgets, or time limits, cleanly checkpoint state, summarize progress, and hand off rather than producing degraded output. (Source 1, Source 4: silent quality degradation is the worst failure mode)

---

## Recommendations

### R1: Build Reliability as the Core Product Differentiator
**Finding support:** Source 1 (context brittleness), Source 2 (15% success rate), Source 3 (40% failure rate), Source 4 (hallucination spirals)
**Goal mapping:** G4 (strategies/secret sauce), G5 (gaps to own)

Every competitor is racing to increase autonomy and capability. Claudius should race to increase reliability and trustworthiness. The market data is clear: autonomous agents fail 40-85% of the time. The winner will be the agent developers trust to run unattended — not the one with the most impressive demo.

### R2: Implement the Hybrid Pipeline-Agentic Architecture Pattern
**Finding support:** Source 6 (CodeRabbit's production-proven system), Source 4 (unbounded agents spiral)
**Goal mapping:** G2 (architecture patterns), G4 (strategies)

CodeRabbit has proven at scale that deterministic pre-processing + bounded agentic reasoning + constrained tool calling produces reliable results. Claudius should adopt this pattern: static analysis first, then AST-aware context assembly, then LLM reasoning within guardrails. Never let the model call tools in an unbounded loop.

### R3: Make Observability a First-Class Feature, Not an Afterthought
**Finding support:** Source 7 (entire ecosystem of bolt-on tools), Source 1 (opaque decision-making)
**Goal mapping:** G5 (gaps to own), G2 (architecture patterns)

The explosion of observability tools (claude-esp, claude_telemetry, claude-code-otel, Dev-Agent-Lens) proves that developers desperately need visibility into agent reasoning. No competitor offers this built-in. Claudius should expose thinking, tool calls, confidence levels, and decision rationale as a core feature.

### R4: Adopt the "Humans On the Loop" / Harness Engineering Model
**Finding support:** Source 5 (Fowler's framework), Source 2 (autonomy trap)
**Goal mapping:** G2 (architecture patterns), G4 (strategies)

Full autonomy fails (Devin, 15%). Micromanagement doesn't scale. The middle path — harness engineering — is where Claudius should land. Build tooling that lets developers define and evolve the constraints, quality checks, and workflow guidance that shape agent behavior. The harness is the product.

### R5: Implement Hallucination Spiral Prevention
**Finding support:** Source 4 (693-line spiral case study), Source 2 (Devin's hallucinated features)
**Goal mapping:** G5 (gaps to own), G4 (strategies)

No current tool has systematic hallucination spiral detection. Claudius should implement: (a) turn-count circuit breakers, (b) diff-size circuit breakers, (c) mandatory re-grounding after errors, (d) explicit assumption tracking with verification gates. GPT-5's pattern from Source 4 — flagging gaps and re-inspecting context — should be the default behavior, not an accident.

### R6: Study These Open Source Repos
**Finding support:** Source 7 (observability tools), supplemental searches
**Goal mapping:** G3 (open source repos to study)

| Repo | What to Study | URL |
|------|--------------|-----|
| claude-esp | Agent observability TUI, fsnotify architecture, JSONL parsing | https://github.com/phiat/claude-esp |
| claude-code-hooks-multi-agent-observability | Hook-based event tracking patterns | https://github.com/disler/claude-code-hooks-multi-agent-observability |
| claude_telemetry | OTel integration, cost tracking, trace export | https://github.com/TechNickAI/claude_telemetry |
| claude-code-otel | Comprehensive OTel solution | https://github.com/ColeMurray/claude-code-otel |
| awesome-claude-code | Curated ecosystem index | https://github.com/hesreallyhim/awesome-claude-code |

### R7: Build Context Engineering as a Core Competency
**Finding support:** Source 1 (context rot), Source 4 (truncation-triggered spirals), Source 6 (CodeRabbit's context pipeline)
**Goal mapping:** G2 (architecture patterns), G5 (gaps to own)

Context quality determines output quality. Claudius needs: (a) AST-aware context selection, (b) dependency-graph-driven file prioritization, (c) context health metrics, (d) session vs. persistent context separation, (e) automatic context compaction at thresholds. CodeRabbit's approach — "learned context selection policies based on PR characteristics" — is the north star.

---

## Open Questions

1. **What's the right circuit breaker threshold?** Source 4 shows 39 turns is catastrophic, but what's the optimal cutoff before creative problem-solving is killed? Needs empirical testing per task type.

2. **Can hallucination spirals be detected semantically?** Turn-count and diff-size are blunt instruments. Is there a way to detect "reasoning built on unverified assumptions" in real-time without a second model?

3. **How should confidence scoring work?** Source 2 shows agents don't know when they're stuck. What signal best correlates with actual failure probability — error rate, token density, tool call patterns, something else?

4. **What's the minimum viable harness?** Source 5 describes harness engineering as an emerging discipline. What's the smallest harness that provides meaningful reliability improvement for Claudius v1?

5. **How do you measure context health?** Source 1 identifies context rot but no one has published metrics for detecting it. Token composition? Instruction-following accuracy? Consistency checks?

6. **Can the agentic flywheel work for coding agents?** Source 5 describes agents recommending harness improvements. Has anyone implemented this for code generation (not just code review)?

7. **What's the right sandboxing cost/benefit trade-off?** Source 6 uses Jailkit+cgroups. Is container-level isolation sufficient, or do coding agents need VM-level isolation for security-sensitive enterprise contexts?

8. **Where exactly does Devin's architecture fail that semi-autonomous tools don't?** Source 2 suggests it's the autonomy level, but is it actually the lack of incremental feedback loops? Could a fully autonomous agent succeed with better circuit breakers and checkpointing?

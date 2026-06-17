# Agent Loop Architecture & Internals

**Research Cluster:** Agent Loop Architecture & Internals
**Date:** 2026-03-06
**Goals:** G1 (Competitive Landscape), G2 (Architecture Patterns), G3 (Open Source Repos), G4 (Strategies & Secret Sauce), G5 (Gaps Claudius Can Own)

---

## Summary

The AI coding agent landscape has converged on a deceptively simple core pattern: a **Think-Act-Observe-Repeat (TAOR) loop** that wraps an LLM with tool-calling capabilities. Every major player — Claude Code, Codex CLI, Aider, OpenHands, and OpenCode — implements some variation of this loop. The differentiators are not in the loop itself but in what surrounds it: edit format design, context window management, sandboxing strategy, memory architecture, and extension models.

Key findings: (1) The agent loop is commodity infrastructure — ~50 lines of core logic across all implementations. (2) Edit format design is a surprisingly deep and unsolved problem that directly impacts code quality. (3) Context window management is the primary engineering challenge, not model capability. (4) Sandboxing is bifurcating into OS-native (Codex) vs. container-based (OpenHands) approaches. (5) Multi-model orchestration (Aider's Architect mode) produces measurably better results than single-model approaches. (6) The "model is the CEO" philosophy dominates — intelligence lives in prompts and model selection, not orchestration code.

---

## Source Analysis

### Finding 1: Claude Code Internals Blog Series (Kotrotsos, 15-Part)

**Source:** [Medium series by Marco Kotrotsos](https://kotrotsos.medium.com/claude-code-internals-part-1-high-level-architecture-9881c68c799f) + [Substack synthesis by Vrungta](https://vrungta.substack.com/p/claude-code-architecture-reverse)

**Status:** Medium paywalled; analysis based on Substack re-synthesis and search metadata covering the full series.

**Key Findings:**

The reverse-engineering reveals Claude Code as a **three-layer architecture**:

1. **Presentation Layer** — React/Ink terminal UI
2. **Core Services** — Agent Loop, Session State, Tool Registry, Permissions
3. **Integration Layer** — Anthropic API Client, Tool Executors, MCP Servers

The fundamental loop is the **TAOR pattern** (Think-Act-Observe-Repeat), described as "~50 lines of logic." The critical insight: **"The runtime is dumb; the model is the CEO."** All intelligence lives in the model and system prompt, not in orchestration logic.

**Primitive Tools System** — Rather than building 100 specialized integrations, Claude Code provides four capability primitives:
- **Read**: File/directory inspection
- **Write**: File creation/modification
- **Execute**: Bash command execution
- **Connect**: External service access via MCP

Bash acts as the universal adapter — anything a human engineer can do from the terminal, the agent can compose.

**Six-Layer Memory System** loads at session initialization:
1. Organization policies (top-level rules)
2. Project configuration (.claude/ directory)
3. Session rules (CLAUDE.md)
4. User preferences (~/.claude/)
5. Auto-learned patterns (MEMORY.md)
6. Conversation history (current session)

**Context Window Management** prevents "Context Collapse" through:
- Auto-compaction at ~50% usage (LLM summarizes its own transcript)
- Sub-agent isolation (heavy research offloaded to separate context windows)
- Semantic tool search (only inject relevant tool definitions)
- Forked contexts for skills that shouldn't pollute the main window

**Eight Universal Failure Modes** identified and solved: runaway loops (maxTurns cap), context collapse (compaction + sub-agents), permission roulette (6-mode system), amnesia (layered memory), monolithic context (sub-agent forking), hard-coded behavior (declarative extensions), black box problem (lifecycle hooks), single-threaded limitation (sub-agents + agent teams).

**Credibility:** High. Based on reverse-engineering v2.0.76 with corroboration from official docs. The analysis is thorough and structurally sound.

---

### Finding 2: Claude Code Official Architecture Documentation

**Source:** [code.claude.com/docs/en/how-claude-code-works](https://code.claude.com/docs/en/how-claude-code-works)

**Status:** Successfully fetched. Official Anthropic documentation.

**Key Findings:**

Anthropic describes Claude Code as an **"agentic harness"** — it provides tools, context management, and execution environment that turn a language model into a coding agent.

The agentic loop operates in three blended phases:
1. **Gather context** — search files, read code, understand the codebase
2. **Take action** — edit files, run commands, make changes
3. **Verify results** — run tests, check output, confirm correctness

Five tool categories: File operations, Search, Execution, Web, Code intelligence. The extension model layers on top: Skills (prompt macros), MCP (external services), Hooks (lifecycle scripts), Sub-agents (delegated work).

**Session architecture** is notably independent — each new session starts fresh without conversation history from previous sessions. Persistence happens through CLAUDE.md (explicit) and auto-memory/MEMORY.md (implicit). Sessions are directory-scoped.

**Context management strategy:** Auto-compaction clears older tool outputs first, then summarizes conversation. Persistent rules should go in CLAUDE.md rather than relying on conversation history. Sub-agents get completely separate context windows.

**Credibility:** Authoritative (first-party). Naturally omits implementation details but confirms the architectural patterns found in the reverse-engineering.

---

### Finding 3: learn-claude-code — Educational Agent Build

**Source:** [github.com/shareAI-lab/learn-claude-code](https://github.com/shareAI-lab/learn-claude-code)

**Status:** Successfully fetched.

**Key Findings:**

A pedagogical rebuild of the Claude Code pattern across 12 progressive sessions, crystallizing the core insight: **"One loop & Bash is all you need."**

The minimal agent loop:
```
User -> messages[] -> LLM -> response
                       |
                  stop_reason == "tool_use"?
                    /              \
                  yes              no
                   |                |
            execute tools      return text
            append results
            loop back -------> messages[]
```

Progressive complexity layers:
| Phase | Sessions | Focus |
|-------|----------|-------|
| Loop | s01-s02 | Basic iteration and tool dispatch |
| Planning | s03-s06 | Planning, subagents, skill loading, context compression |
| Persistence | s07-s08 | File-based task graphs, background execution |
| Teams | s09-s12 | Multi-agent coordination, isolation, autonomous claiming |

Key architectural patterns demonstrated:
- **Tool dispatch via dictionary lookup** — adding a tool means adding one handler
- **Subagent isolation** — child agents receive fresh messages[] arrays
- **Dynamic knowledge injection** — skills load via tool_result, not system prompt
- **Three-layer context compression** — addresses token limits in extended sessions
- **Background operations** — daemon threads for long-running commands with notification injection

**Credibility:** High for pedagogical purposes. Deliberately omits production concerns (permissions, event buses, MCP runtime) but accurately captures the core patterns.

---

### Finding 4: OpenAI Codex CLI — Rust Rewrite

**Source:** [InfoQ article](https://www.infoq.com/news/2025/06/codex-cli-rust-native-rewrite/) + [GitHub Discussion #1174](https://github.com/openai/codex/discussions/1174)

**Status:** Both successfully fetched.

**Key Findings:**

OpenAI rewrote Codex CLI from TypeScript to Rust, addressing three categories:

**Performance & Distribution:**
- Zero-dependency install (eliminates Node v22+ requirement)
- No runtime garbage collection, lower memory consumption
- As of v0.98.0 (Feb 2026): 95.7% Rust

**OS-Level Sandboxing** — The standout differentiator. Granular `SandboxPermission` enums aggregated into `SandboxPolicy`:
- **macOS**: Apple Seatbelt via `/usr/bin/sandbox-exec` with parameterized read/write/network policies
- **Linux**: Custom CLI using Landlock + seccomp (kernel-level), plus Bubblewrap (bwrap) for mount namespace isolation added in v0.97.0

Sandbox policies apply to entire process trees, with writable roots parameterized for CWD, temp folders, or full disk.

**Wire Protocol & Extensibility:**
- Protocol defined in `codex-rs/core/src/protocol.rs` (currently unstable)
- Two approaches under consideration: separate process model (LSP/MCP-style) vs. WASM embedding (Extism)
- MCP server support exists, communicating via newline-delimited JSON streams
- Dual role: Codex can act as both MCP client and server

**Credibility:** High. First-party discussion plus industry reporting. The sandboxing architecture is the most mature in the space.

**Negative Finding:** The Rust rewrite is still approaching feature parity. Config file support, free tier access, and login workflows were noted gaps. The wire protocol is explicitly "unstable." This suggests a production-readiness risk for the extensibility story.

---

### Finding 5: Aider's Edit Format Architecture

**Source:** [aider.chat/docs/more/edit-formats.html](https://aider.chat/docs/more/edit-formats.html)

**Status:** Successfully fetched.

**Key Findings:**

Aider has invested heavily in solving the edit format problem — how to get LLMs to reliably modify existing code files. Multiple formats exist because **no single format works well across all models**:

| Format | Mechanism | Best For |
|--------|-----------|----------|
| **Whole** | LLM returns entire updated file | Simple, but wasteful for large files |
| **Diff** | Search/replace blocks with merge-conflict-style markers | Most models; efficient for targeted changes |
| **Diff-Fenced** | Filepath inside fence instead of before it | Gemini family (conformance issues with standard diff) |
| **Udiff** | Simplified unified diff syntax | GPT-4 Turbo (reduced lazy coding tendencies) |
| **Editor-Diff / Editor-Whole** | Streamlined for architect mode | Two-model workflows |

The core design insight: **LLMs struggle with line numbers.** Different models have different failure modes around formatting, so the edit format must be tuned per model family. This is a practical engineering problem, not a theoretical one.

**Credibility:** High. First-party documentation from a tool processing 15 billion tokens/week. The format diversity itself is evidence of the difficulty.

**Negative Finding:** The documentation is thin on benchmarks and technical reasoning for *why* LLMs fail at line numbers. The approach is empirical ("this format works for this model") rather than principled.

---

### Finding 6: Aider's Architect Mode

**Source:** [aider.chat/2024/09/26/architect.html](https://aider.chat/2024/09/26/architect.html)

**Status:** Successfully fetched.

**Key Findings:**

Architect mode implements a **two-stage separation of concerns**:

1. **Architect Model** — Describes *how* to solve the coding problem (plain text reasoning)
2. **Editor Model** — Receives the architect's solution and produces formatted code edits

This emerged from OpenAI's o1 release: reasoning models excel at problem-solving but struggle with consistently formatted output. The separation lets each model play to its strengths.

**Benchmark Results:**
- **Top score:** o1-preview (Architect) + DeepSeek or o1-mini (Editor) = **85% pass rate**
- o1-preview + Claude 3.5 Sonnet = **82.7%**
- **Self-pairing benefits:** Many models improved when used for both roles (Sonnet, GPT-4o, GPT-4o-mini)
- **Editor versatility:** DeepSeek was particularly effective as editor across multiple architect models

The approach became practical due to "rapid improvements in the speed and costs of frontier models" making multi-step inference feasible for interactive use.

**Credibility:** High. Quantitative benchmarks on standard evaluation sets. The pattern has been adopted by the broader community.

---

### Finding 7: Aider Repository Overview

**Source:** [github.com/Aider-AI/aider](https://github.com/Aider-AI/aider)

**Status:** Successfully fetched.

**Key Stats:** 41.6k stars, 4k forks, 168 contributors, 13,102 commits. Python (80%), Apache-2.0. v0.86.0 (Aug 2025). 5.3M+ PyPI installs. **88% of new release code written by Aider itself.**

**Key Architectural Features:**
- **Repository mapping** — Creates a map of the entire codebase for context in larger projects
- **Git-native** — Automatically commits changes with sensible messages; all AI changes are diffable/undoable via standard git
- **Multi-model** — Supports Claude, GPT, DeepSeek, o1/o3, local models, and web chat interfaces
- **Quality loops** — Automatic linting and testing with error-fixing loops
- **100+ languages** via tree-sitter integration

**Credibility:** Authoritative. The repo's scale (15B tokens/week, 88% self-written code) makes it the most battle-tested open-source coding agent.

---

### Finding 8: OpenHands (ex-OpenDevin)

**Source:** [github.com/All-Hands-AI/OpenHands](https://github.com/All-Hands-AI/OpenHands)

**Status:** Successfully fetched.

**Key Stats:** 68.7k stars, 8.6k forks, 481 contributors, 6,202 commits. Python (75.9%), TypeScript (22.0%). MIT license (core). v1.4.0 (Feb 2026).

**Architecture:**
- **Software Agent SDK** — Composable Python library for defining agents programmatically
- **Container-based sandboxing** — Docker-based runtime environments (contrast with Codex's OS-level approach)
- **Multiple deployment modes:** CLI, Local GUI (REST + React SPA), Cloud platform, Enterprise (self-hosted K8s)
- **SWE-Bench score: 77.6** — among the highest published benchmarks
- Enterprise features: Slack/Jira/Linear integrations, RBAC, collaboration

**Credibility:** High. Largest star count in the space. Academic backing (arXiv paper). Enterprise deployment validates production readiness.

**Negative Finding:** The enterprise directory uses a source-available license requiring purchase for >1 month use. The open-source story has a commercial ceiling.

---

### Finding 9: OpenCode — Terminal-Native Agent

**Source:** [github.com/opencode-ai/opencode](https://github.com/opencode-ai/opencode)

**Status:** Successfully fetched. **ARCHIVED** as of September 2025; continued as "Crush" by the original author and Charm team.

**Key Stats:** 11.3k stars, 1.1k forks, 185 commits. Go (Bubble Tea TUI). GoReleaser.

**Architecture:**
- **Go + Bubble Tea** — Terminal UI framework from Charm
- **SQLite persistence** — Session history and metadata stored locally
- **LSP integration** — Language Server Protocol for code intelligence (disabled by default for performance)
- **Three agent specializations:** Coder (code gen), Task (complex ops), Title (session naming)
- **Auto-compaction at 95% context utilization** — aggressive threshold vs. Claude Code's ~50%
- **Hierarchical config:** Home -> XDG -> Project-local .opencode.json
- **Broad provider support:** 13+ model providers including Copilot API

**Credibility:** Moderate. Archived project, but the Go/Bubble Tea architecture and LSP integration represent a distinct approach worth studying. The "Crush" continuation suggests the core ideas are sound.

**Negative Finding:** Archival after only 185 commits suggests either rapid iteration or abandoned ambition. The LSP integration being disabled by default hints at performance issues that weren't resolved.

---

## Comparison Table

| Dimension | Claude Code | Codex CLI | Aider | OpenHands | OpenCode |
|-----------|-------------|-----------|-------|-----------|----------|
| **Language** | TypeScript/Shell/Python | Rust (was TS) | Python | Python/TS | Go |
| **Loop Pattern** | TAOR (~50 lines) | Agentic harness | Tool-calling loop | Agent SDK loop | Tool-calling loop |
| **Edit Strategy** | Primitive tools (Read/Write/Execute) | Direct file ops | Multiple edit formats (5+) | Agent-driven edits | File read/write tools |
| **Sandboxing** | Permission modes (6-tier) | OS-level (Seatbelt/Landlock/seccomp) | None (git-based safety) | Docker containers | None |
| **Context Mgmt** | Auto-compact @ ~50%, sub-agents | Not documented | Repo map, architect mode | Separate agent contexts | Auto-compact @ 95% |
| **Memory** | 6-layer hierarchy + auto-memory | Not documented | Git history as memory | Session persistence | SQLite sessions |
| **Extension Model** | Skills/MCP/Hooks/Sub-agents/Plugins | Wire protocol + MCP | Model selection + edit formats | Agent SDK + integrations | MCP + LSP |
| **Git Integration** | Full (commits, branches, worktrees) | Basic | Deep (auto-commits, maps) | Basic | Basic |
| **Multi-Model** | Model switching (/model) | OpenAI only | Architect+Editor, any provider | Multi-provider | 13+ providers |
| **Stars** | 74.6k | N/A (bundled) | 41.6k | 68.7k | 11.3k |
| **Maturity** | Production | Rewriting | Production | Production | Archived |

---

## Patterns

### Pattern 1: The TAOR Loop Is Commodity Infrastructure

Every agent implements the same fundamental loop: send messages to LLM, check if it wants to use tools, execute tools, append results, repeat until done. The learn-claude-code project proves this can be built in ~50 lines. **The loop itself is not a differentiator.** Competition happens in everything around it.

### Pattern 2: "Bash Is the Universal Adapter"

Claude Code, learn-claude-code, and OpenCode all converge on bash/shell execution as the primary tool. Rather than building specialized integrations, bash provides composable access to the entire developer toolchain. The insight: **the developer's existing tools ARE the agent's tools.** MCP and LSP extend this to structured protocols, but bash remains the foundation.

### Pattern 3: Context Window as Scarce Resource

Every project treats context management as a first-class engineering problem:
- Claude Code: 6-layer memory + auto-compaction at 50% + sub-agent isolation
- Aider: Repository mapping + architect mode (offloads reasoning to separate context)
- OpenCode: Aggressive auto-compaction at 95%
- OpenHands: Separate agent contexts

The strategies differ but the problem is universal: **context collapse kills agent performance.** The most sophisticated approach (Claude Code's layered system) treats context like a memory hierarchy with L1/L2/L3 caching semantics.

### Pattern 4: Edit Format Is an Unsolved Problem

Aider's investment in 5+ edit formats reveals that **reliably getting LLMs to modify existing code is harder than it looks.** Different model families need different formatting. Line numbers are unreliable. Search/replace blocks work better than unified diffs for most models. This is an active area of empirical research, not settled engineering.

### Pattern 5: Two-Model Orchestration Beats Single-Model

Aider's Architect mode demonstrates measurable improvement (85% vs. lower single-model scores) by separating reasoning from code editing. This pattern — using a "thinker" model and a "doer" model — is likely to become standard as model costs decrease and specialization increases.

### Pattern 6: Sandboxing Strategies Are Bifurcating

Two distinct approaches:
- **OS-level** (Codex): Seatbelt, Landlock, seccomp, Bubblewrap. Fine-grained, low overhead, platform-specific.
- **Container-level** (OpenHands): Docker-based isolation. Heavier but platform-agnostic and familiar to developers.

Claude Code takes a third path: **permission-based trust** rather than technical isolation. This is the weakest security model but the most user-friendly.

### Pattern 7: The Harness Shrinks Over Time

The Substack analysis notes Claude Code's "co-evolution" principle: **the harness shrinks as models improve.** Scaffolding is deleted with each release. This suggests that over-engineering the orchestration layer is a strategic mistake — the model will eventually handle what the harness currently manages.

---

## Recommendations

### R1: Invest in Edit Format Research, Not Loop Engineering
**Supports:** G2 (Architecture Patterns), G5 (Gaps)
**Findings:** #5 (Aider edit formats), #6 (Architect mode)

The agent loop is solved. Edit format design is not. Aider has 5+ formats and still hasn't converged. Claudius should treat edit format selection as a first-class research problem — building a format evaluation framework that benchmarks reliability across models. An adaptive edit format system that auto-selects the best format per model would be a meaningful differentiator.

### R2: Implement Multi-Model Orchestration from Day One
**Supports:** G4 (Strategies), G5 (Gaps)
**Findings:** #6 (Architect mode), #2 (Claude Code sub-agents)

Aider's Architect mode shows 85% pass rates with model pairing vs. lower single-model scores. Claude Code's sub-agents already isolate contexts but don't specialize models by role. Claudius should build architect/editor separation into its core loop, allowing different models for reasoning vs. code generation. This is where the field is heading; being there first is an advantage.

### R3: Build a Layered Memory System with Cross-Session Learning
**Supports:** G4 (Strategies), G5 (Gaps)
**Findings:** #1 (Claude Code 6-layer memory), #3 (learn-claude-code skill loading)

Claude Code's 6-layer memory hierarchy is the most sophisticated in the space, but auto-memory (MEMORY.md) is rudimentary: first 200 lines loaded, no semantic retrieval. Claudius can own the "agent that actually learns" narrative by building semantic memory with embedding-based retrieval, cross-project pattern transfer, and explicit learning workflows. A sibling project's memory research directly informs this.

### R4: Adopt Hybrid Sandboxing — OS-Level with Permission Escalation
**Supports:** G2 (Architecture Patterns), G4 (Strategies)
**Findings:** #4 (Codex sandboxing), #8 (OpenHands containers), #1 (Claude Code permissions)

Codex's OS-level sandboxing is the gold standard for security, but its platform-specificity is a liability. OpenHands' Docker approach is portable but heavy. Claude Code's permission model is lightweight but insecure. Claudius should implement a hybrid: OS-level sandboxing as the default with a permission-based escalation system for trusted operations. Study `codex-rs/linux-sandbox/` for the Landlock/seccomp implementation.

### R5: Study These Open Source Repos in Depth
**Supports:** G3 (Open Source Repos)
**Findings:** #3, #7, #8, #9

Priority order for codebase study:

| Repo | Why Study It | Key Files/Areas |
|------|-------------|-----------------|
| [learn-claude-code](https://github.com/shareAI-lab/learn-claude-code) | Cleanest pedagogical implementation of agent loop patterns | `agents/s01-s12/`, progressive complexity |
| [Aider](https://github.com/Aider-AI/aider) | Edit format research, repo mapping, git integration | Edit format implementations, repo map, architect mode |
| [OpenHands](https://github.com/All-Hands-AI/OpenHands) | Agent SDK design, container sandboxing, highest SWE-Bench | Agent definitions, sandbox runtime |
| [openai/codex](https://github.com/openai/codex) | Rust sandboxing implementation, wire protocol | `codex-rs/core/src/protocol.rs`, `codex-rs/linux-sandbox/` |
| [OpenCode/Crush](https://github.com/opencode-ai/opencode) | Go/Bubble Tea TUI, LSP integration, SQLite sessions | TUI architecture, LSP bridge |

### R6: Own the "Transparent Agent" Narrative
**Supports:** G5 (Gaps)
**Findings:** #1 (Claude Code hooks/black box), #4 (Codex wire protocol)

Claude Code solved the "black box" problem with lifecycle hooks, but observability is still shallow — you can trigger scripts at lifecycle events, but you can't inspect the agent's reasoning chain, see tool selection rationale, or replay decisions. Claudius can differentiate by building deep observability: reasoning traces, decision explanations, tool selection logs, and replay/debug capabilities. No existing tool does this well.

### R7: Context Management Should Be Configurable, Not Fixed
**Supports:** G2 (Architecture Patterns), G5 (Gaps)
**Findings:** #1 (Claude Code 50% compaction), #9 (OpenCode 95% compaction), #2 (sub-agent isolation)

The compaction threshold varies wildly: Claude Code compacts at ~50%, OpenCode at 95%. Neither is universally correct. Claudius should expose context management as a configurable strategy — letting users choose aggressive compaction (long tasks, less context fidelity) vs. conservative compaction (short tasks, maximum context). Provide presets: "marathon mode" vs. "sprint mode."

---

## Open Questions

1. **Why do LLMs fail at line numbers?** Aider's edit format research demonstrates the problem empirically but doesn't explain the mechanism. Is it tokenization? Positional encoding? Training data distribution? Understanding this could unlock better edit formats.

2. **What is the optimal compaction threshold?** Claude Code uses ~50%, OpenCode uses 95%. Is there a principled way to determine when to compact based on task characteristics rather than a fixed percentage?

3. **How does Claude Code's sub-agent system actually orchestrate?** The reverse engineering reveals three built-in variants (Explore, Plan, General-purpose) but the coordination protocol between parent and child agents is opaque. How are results merged? How are conflicts resolved?

4. **Will WASM-based extensions displace MCP?** Codex is evaluating WASM embedding (Extism) as an alternative to the process-based MCP model. If WASM wins, the extension ecosystem shifts fundamentally. Worth monitoring.

5. **What killed OpenCode?** Archived after 185 commits and 11.3k stars. Was it technical debt, Go ecosystem limitations for AI tooling, team dynamics, or market timing? The "Crush" rebrand suggests the ideas survived but the implementation didn't.

6. **How does Aider's repo mapping actually work?** The repository mentions creating "a map of your entire codebase" using tree-sitter, but implementation details of the mapping algorithm, update strategy, and context injection are not documented publicly. This is likely key IP.

7. **Is the "harness shrinks over time" thesis correct?** If so, heavy investment in orchestration logic is a depreciating asset. If not, the harness is the product. This is the most important strategic question for Claudius.

---

## Sources

- [Claude Code Internals Part 1 — Kotrotsos (Medium)](https://kotrotsos.medium.com/claude-code-internals-part-1-high-level-architecture-9881c68c799f)
- [Claude Code Internals Part 2 — The Agent Loop (Medium)](https://kotrotsos.medium.com/claude-code-internals-part-2-the-agent-loop-5b3977640894)
- [Claude Code Architecture Reverse Engineered — Vrungta (Substack)](https://vrungta.substack.com/p/claude-code-architecture-reverse)
- [How Claude Code Works — Official Docs](https://code.claude.com/docs/en/how-claude-code-works)
- [learn-claude-code — GitHub](https://github.com/shareAI-lab/learn-claude-code)
- [Codex CLI Rust Rewrite — InfoQ](https://www.infoq.com/news/2025/06/codex-cli-rust-native-rewrite/)
- [Codex CLI Going Native — GitHub Discussion](https://github.com/openai/codex/discussions/1174)
- [Aider Edit Formats](https://aider.chat/docs/more/edit-formats.html)
- [Aider Architect Mode](https://aider.chat/2024/09/26/architect.html)
- [Aider — GitHub](https://github.com/Aider-AI/aider)
- [OpenHands — GitHub](https://github.com/All-Hands-AI/OpenHands)
- [OpenCode — GitHub](https://github.com/opencode-ai/opencode)

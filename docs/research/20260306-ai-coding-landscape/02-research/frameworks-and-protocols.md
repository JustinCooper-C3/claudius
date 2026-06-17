# Frameworks, Protocols & Platform Infrastructure

**Research Cluster** | AI Coding Landscape
**Date:** 2026-03-06
**Goals:** G1 (Competitive Landscape), G2 (Architecture Patterns), G3 (Open Source Repos), G4 (Strategies & Secret Sauce), G5 (Gaps Claudius Can Own)

---

## Summary

The agent framework landscape in early 2026 is consolidating around a few dominant patterns: graph-based orchestration (LangGraph), role-based crews (CrewAI), and layered enterprise architectures (Microsoft Agent Framework). Python dominates, with Mastra as the sole serious TypeScript contender. The protocol layer is settling into a clear two-layer standard: MCP for agent-to-tool communication and A2A for agent-to-agent coordination, both now under Linux Foundation governance. Meanwhile, platform-level shifts -- Anthropic's plugin marketplace and GitHub's agentic workflows -- are creating new distribution channels and execution surfaces that any serious agent framework must accommodate.

The critical strategic question for Claudius: building on Mastra would provide a fast TypeScript foundation but couples Claudius to a VC-backed framework's roadmap. Going framework-free with MCP compliance gives maximum control but requires more upfront investment. The protocol question is clearer: MCP support is non-negotiable, A2A support is strongly recommended.

---

## Source Analysis

### Finding 1: LangGraph -- Graph-Based Stateful Agent Orchestration

**Source:** https://www.langchain.com/langgraph
**Reliability:** High (first-party, verifiable stats)

LangGraph is the dominant agent orchestration framework with ~36.8M monthly PyPI downloads. Its architecture rejects "black-box cognitive architectures" in favor of low-level graph primitives that enable custom control flows.

**Key Technical Details:**
- MIT-licensed, Python-first
- Graph-based state machines with built-in persistence across sessions
- Native token-by-token streaming with zero overhead claims
- Human-in-the-loop via interrupts for approval workflows
- Pairs with LangSmith for debugging, evaluation, and one-click deployment
- Enterprise adopters: Klarna, Elastic, Cloudflare, LinkedIn

**Architecture Pattern:** Graph nodes represent agent steps; edges represent transitions with conditional routing. State is a first-class concept persisted between invocations. This is essentially a finite state machine with LLM-powered transitions.

**What Works:** The graph abstraction is genuinely flexible -- supports single-agent, multi-agent, and hierarchical patterns without framework lock-in. The persistence model enables long-running workflows.

**What Doesn't:** Python-only. The LangChain ecosystem carries significant dependency weight and complexity. LangSmith creates a commercial lock-in vector for production observability.

**Relevance to Claudius:** LangGraph validates that graph-based state machines are the winning abstraction for agent orchestration. Claudius should adopt this pattern but in TypeScript, without the LangChain dependency baggage. [G2, G4]

---

### Finding 2: CrewAI -- Role-Based Crews + Event-Driven Flows

**Source:** https://github.com/crewAIInc/crewAI
**Reliability:** High (45.3k stars, active development)

CrewAI's dual architecture -- Crews for autonomous collaboration, Flows for deterministic control -- represents the most developer-friendly multi-agent abstraction. 100k+ certified developers through training programs.

**Key Technical Details:**
- Python (>=3.10, <3.14), independent of LangChain
- Crews: role/goal/backstory-defined agents with sequential or hierarchical process types
- Flows: event-driven with conditional branching, `or_`/`and_` logical operators, Pydantic-based state
- YAML configuration for agent and task definitions
- CrewAI AMP: enterprise offering with on-premise/cloud deployment
- 45.3k stars, 6.1k forks, 2,036 commits

**Architecture Pattern:** Two execution modes -- Crews (agent autonomy with delegation) and Flows (deterministic pipelines with state management). The real power emerges when nesting Crews inside Flows for controlled autonomy.

**What Works:** The role/backstory mental model is exceptionally intuitive. YAML-driven configuration lowers the barrier to entry. The Crew+Flow composition pattern elegantly balances autonomy with control.

**What Doesn't:** Python-only. The "autonomous agents with backstories" pattern can lead to unpredictable behavior in production. Enterprise features are paywalled.

**Relevance to Claudius:** The Crew+Flow dual-mode pattern is worth studying. For a coding assistant, the "role-based crew" metaphor maps well to specialized sub-agents (reviewer, coder, architect). [G2, G4]

---

### Finding 3: AutoGen / Microsoft Agent Framework -- Layered Architecture with Enterprise Convergence

**Source:** https://github.com/microsoft/autogen
**Reliability:** High but in flux (55.2k stars, but transitioning to new framework)

AutoGen is in a complex transition state. The original framework (55.2k stars) is in maintenance mode. Microsoft is converging AutoGen and Semantic Kernel into a new "Microsoft Agent Framework" targeting GA Q1 2026. Meanwhile, the original creators forked to AG2 as a community project.

**Key Technical Details:**
- Three-layer architecture: Core API (message passing, event-driven runtime), AgentChat API (rapid prototyping), Extensions API (tools, LLM clients)
- Python 3.10+ and .NET support (rare cross-language capability)
- MCP server support for tool integration
- AutoGen Studio: no-code GUI for workflow building
- Magentic-One: reference implementation for complex tasks

**The Split:**
- **AutoGen (Microsoft):** Maintenance mode, bug fixes only. Users directed to Microsoft Agent Framework
- **AG2 (Community Fork):** Maintains AutoGen 0.2 compatibility, retains PyPI packages and Discord
- **Microsoft Agent Framework:** Merges AutoGen abstractions with Semantic Kernel enterprise features (session state, middleware, telemetry). GA Q1 2026, Process Framework GA Q2 2026

**Architecture Pattern:** Layered architecture with clear separation between core messaging, opinionated agent patterns, and extensibility. The convergence with Semantic Kernel adds enterprise middleware (DI, telemetry, session management).

**What Works:** The layered architecture is the most enterprise-ready design. .NET support opens doors Python frameworks can't. The Core API's message-passing model is clean and testable.

**What Doesn't:** The fragmentation (3-4 forks) has created massive community confusion. Migration costs are real. The enterprise focus adds complexity inappropriate for individual developers.

**Negative Finding:** Framework fragmentation kills adoption. When AutoGen split, the community fractured and trust eroded. Claudius must avoid this by maintaining a single, clear project identity. [G1, G4]

---

### Finding 4: Mastra -- TypeScript-First Agent Framework

**Source:** https://github.com/mastra-ai/mastra
**Reliability:** High (21.8k stars, 300k+ weekly NPM downloads, YC W25, $13M seed)

Mastra is the only major TypeScript-first agent framework. Built by the Gatsby team, it occupies a unique position as the go-to choice for TypeScript/Node.js developers.

**Key Technical Details:**
- TypeScript-first, from the Gatsby team
- 40+ LLM provider routing through one interface
- Graph-based workflow engine: `.then()`, `.branch()`, `.parallel()`
- Built-in RAG with memory and semantic recall
- MCP server support (both consuming and exposing via MCP)
- Human-in-the-loop with persistent suspend/resume
- Integrates with React, Next.js, Vercel AI SDK, CopilotKit
- 21.8k stars, 1.7k forks, 356 contributors, 1.7k dependents
- $13M seed round, Y Combinator W25

**Architecture Pattern:** Similar graph-based orchestration to LangGraph but with TypeScript idioms. Workflow primitives (`.then()`, `.branch()`, `.parallel()`) feel native to JS developers. MCP integration is bidirectional -- agents can both consume and expose MCP interfaces.

**What Works:** TypeScript-first is a genuine differentiator. The workflow API is elegant. MCP support is comprehensive. The Vercel/Next.js ecosystem integration opens the web developer audience.

**What Doesn't:** Still maturing (v1.0 was December 2025). Smaller ecosystem than Python alternatives. Heavy VC funding creates potential misalignment between open-source community and commercial pressures.

**Critical Question for Claudius:** Mastra is the obvious "build on top of" candidate. But Claudius is specifically about coding assistants, not general agent applications. Mastra's abstractions (workflows, RAG, multi-provider routing) may be over-generalized for the CLI coding agent use case. [G1, G3, G5]

---

### Finding 5: Pydantic AI -- Type-Safe Execution with Durable State

**Source:** https://github.com/pydantic/pydantic-ai
**Reliability:** High (15.3k stars, 3.6k dependents, built by Pydantic team)

Pydantic AI leverages Pydantic's validation infrastructure (already the validation layer for OpenAI, Google ADK, and Anthropic SDKs) to build a type-safe agent framework with durable execution.

**Key Technical Details:**
- Python, built on Pydantic validation
- Dependency injection system with generic type parameters
- Tool functions validated via Pydantic, with automatic retry on validation failures
- Durable execution: preserves progress across failures and restarts
- Graph support via type-hint-based definitions
- 30+ LLM providers, MCP integration
- 15.3k stars, 402 contributors, 215 releases (v1.66.0)
- Pydantic Logfire integration for observability

**Architecture Pattern:** Type-safe agent definitions with dependency injection. Tools are decorated functions with docstrings auto-converted to LLM descriptions. The DI system enables clean test isolation -- a pattern Claudius's spec-driven workflow already values.

**What Works:** The DI pattern is excellent for testing. Durable execution is a killer feature for long-running coding tasks. Type safety catches integration errors at build time. The Pydantic validation foundation is battle-tested.

**What Doesn't:** Python-only. Tightly coupled to Pydantic ecosystem. The type-hint-based graph definitions are less intuitive than explicit graph construction.

**Relevance to Claudius:** The DI pattern and durable execution model are directly applicable. Claudius should implement similar patterns in TypeScript -- DI-based tool registration, type-safe agent definitions, and checkpoint-based state recovery. [G2, G4]

---

### Finding 6 & 7: MCP + A2A -- The Emerging Protocol Layer

**Sources:** https://www.clarifai.com/blog/mcp-vs-a2a-clearly-explained, https://auth0.com/blog/mcp-vs-a2a/
**Reliability:** High (multiple corroborating sources, NIST involvement, Linux Foundation governance)

MCP and A2A have emerged as complementary standards forming the communication stack for AI agents. Both are now under Linux Foundation governance (AAIF). IBM's competing ACP merged with A2A in August 2025, consolidating the landscape.

**MCP (Model Context Protocol) -- Vertical Integration:**
- Agent-to-tool communication
- Transport: JSON-RPC 2.0 over stdio (local) or HTTP+SSE (network)
- Three primitives: Tools (model-invoked), Resources (app-controlled data), Prompts (user templates)
- App controls what the model can access (security by design)
- 97M+ monthly downloads across Python and TypeScript SDKs
- Donated to Linux Foundation AAIF (December 2025)

**A2A (Agent-to-Agent Protocol) -- Horizontal Integration:**
- Agent-to-agent coordination and delegation
- Transport: JSON-RPC over HTTP/HTTPS, SSE for streaming, webhooks for async
- Discovery via Agent Cards at `/.well-known/agent.json`
- Task lifecycle: Submitted -> Working -> Input-Required -> Completed/Failed/Canceled
- Multipart messages: TextPart, FilePart, DataPart
- OAuth 2.0 / PKCE authentication
- 100+ enterprise supporters (Google-originated)

**ACP Merger:** IBM's Agent Communication Protocol merged with A2A under the Linux Foundation in August 2025, eliminating the third competing standard and strengthening A2A's position.

**NIST Involvement:** On February 17, 2026, NIST established the AI Agent Standards Initiative, signaling regulatory interest in protocol standardization.

**Architecture Pattern:** Two-layer communication stack:
```
Agent-to-Agent Layer (A2A)
  - Discovery, delegation, task lifecycle
  - Horizontal coordination between autonomous agents
Agent-to-Tool Layer (MCP)
  - Tool invocation, resource access, prompt templates
  - Vertical capability enhancement for individual agents
```

**Relevance to Claudius:** MCP compliance is non-negotiable -- it's the lingua franca for tool integration and has Anthropic's backing. A2A support is strongly recommended for multi-agent scenarios and future-proofing. [G1, G2, G5]

---

### Finding 8: Goose by Block -- MCP-Native Coding Agent

**Source:** https://github.com/block/goose
**Reliability:** High (32.5k stars, Apache 2.0, Block/Square backing)

Goose is the closest direct competitor to what Claudius aims to be: an open-source, MCP-native coding agent that executes complete development workflows autonomously.

**Key Technical Details:**
- Rust core (57.1%) with TypeScript (35%) for extensions
- MCP as the primary extensibility mechanism
- Desktop app + CLI dual interface
- Multi-model support for cost/performance optimization
- Recipe-based workflow system
- Custom distributions for branded/preconfigured builds
- 32.5k stars, 3k forks, 409 contributors, Apache 2.0

**Architecture Pattern:** Rust for performance-critical core, TypeScript for the extension layer, MCP as the universal adapter for capabilities. The recipe system allows declarative workflow definitions.

**What Works:** MCP-native architecture means every capability is a standard MCP server -- maximally extensible. Rust core provides performance. The custom distribution model enables white-label scenarios.

**What Doesn't:** Rust raises the contribution barrier significantly. The project is backed by Block (formerly Square) which means enterprise priorities may diverge from individual developer needs. Documentation is still maturing.

**Direct Competitive Implications:** Goose validates the MCP-native approach for coding agents. Claudius differentiates by being TypeScript throughout (lower contribution barrier than Rust) and by focusing on the Claude Code augmentation angle rather than being model-agnostic. [G1, G3, G5]

---

### Finding 9: Anthropic Official Plugin Marketplace

**Source:** https://github.com/anthropics/claude-plugins-official
**Reliability:** High (9.2k stars, Anthropic-maintained)

Anthropic has launched an official plugin ecosystem for Claude Code with a curated marketplace, standardized plugin structure, and enterprise private marketplace support.

**Key Technical Details:**
- Standard plugin structure: `plugin.json` (metadata), `.mcp.json` (MCP config), `commands/`, `agents/`, `skills/`
- Two categories: Internal (Anthropic) and External (community/partner)
- Installation: `/plugin install {name}@claude-plugin-directory` or `/plugin > Discover`
- MCP servers as the integration backbone
- Enterprise: private marketplaces, admin-controlled plugin access, starter templates
- 11 launch plugins covering productivity, enterprise search, marketing, sales
- Submission via review process (quality + security gates)
- 9.2k stars, 909 forks, 82 commits

**Architecture Pattern:** Plugins are composable units containing commands (user-invoked), agents (autonomous), and skills (reusable capabilities), all unified through MCP. The marketplace is a curated directory, not a package registry.

**Strategic Significance:** This is the distribution channel for Claude Code extensions. Claudius features that ship as plugins get access to the entire Claude Code user base. The plugin structure (commands + agents + skills + MCP) defines the packaging format Claudius must support.

**Relevance to Claudius:** Claudius should be both a consumer and producer of Claude Code plugins. Building Claudius features as plugins ensures compatibility with the official ecosystem and provides a distribution channel. The plugin.json + .mcp.json structure should be Claudius's packaging format. [G1, G4, G5]

---

### Finding 10: Mother MCP -- Auto-Provisioning Agent Skills

**Source:** https://github.com/dmgrok/mcp_mother_skills
**Reliability:** Low-Medium (3 stars, early-stage, but novel concept)

Mother MCP is an early-stage project that automatically detects a project's tech stack and provisions relevant AI agent skills. Think "npm for AI skills."

**Key Technical Details:**
- 3-tier detection: GitHub SBOM API (340+ packages) -> Specfy analyzer (700+ technologies) -> local scanning (offline fallback)
- Supports Claude Code, GitHub Copilot, OpenAI Codex, Vercel v0
- Installs skills to agent-specific directories (`.claude/skills`, `.github/skills`, `.codex/skills`)
- Fetches from Agent Skills Directory: 112+ skills across 6 providers (Anthropic 16, GitHub 26, OpenAI 12, HuggingFace 8, Vercel 3, SkillCreator.ai 47)
- Configurable private registries via `.mcp/mother/config.yaml`
- Skill bundles: curated collections (frontend-react, fullstack-nextjs, etc.)

**Architecture Pattern:** Clean separation between detection (what tech stack exists), matching (what skills apply), and installation (where to put them). The registry is external -- Mother MCP is purely a consumer/installer.

**What Works:** The concept of auto-provisioning agent capabilities based on project context is genuinely novel and useful. The multi-agent support (Claude, Copilot, Codex) makes it agent-agnostic.

**What Doesn't:** 3 stars suggests minimal adoption. The skill registry ecosystem is immature. Quality signals are delegated to upstream registries that may not exist yet.

**Relevance to Claudius:** The auto-provisioning concept is directly applicable. Claudius should implement project-context-aware skill loading -- detecting the tech stack and automatically configuring relevant tools, prompts, and capabilities. This could be a differentiating feature. [G2, G4, G5]

---

### Finding 11: GitHub Agentic Workflows -- Markdown-Defined Agent Automation

**Source:** https://github.blog/changelog/2026-02-13-github-agentic-workflows-are-now-in-technical-preview/
**Reliability:** High (GitHub official, technical preview since Feb 2026)

GitHub Agentic Workflows allow defining CI/CD automation in plain Markdown that gets compiled to GitHub Actions. Agents (Copilot CLI, Claude Code, or OpenAI Codex) execute within sandboxed Actions environments.

**Key Technical Details:**
- Markdown files with YAML frontmatter in `.github/workflows/`
- `gh aw compile` converts markdown to `.lock.yml` (standard Actions YAML)
- Defense-in-depth security: read-only default, safe-outputs for write operations, sandboxed execution, network isolation, tool allowlisting
- Triggers: GitHub events (issues, PRs), schedules, manual dispatch, comment commands
- Agent engines: Copilot CLI, Claude Code, OpenAI Codex (configurable)
- ~2 Copilot premium requests per run (execution + guardrail validation)
- Native GitHub MCP Server access for repo/issue/PR context
- PRs never auto-merged -- humans remain in approval loop

**Architecture Pattern:** Declarative goals (markdown) compiled to executable workflows (YAML). Agents operate in a "sub-loop" with sandbox constraints while humans control the "outer loop" (PR approval). The safe-outputs mechanism is a whitelist of permitted write operations.

**Security Model:**
```
Markdown Definition (goals + permissions + safe-outputs)
  -> gh aw compile -> Lock File (deterministic Actions YAML)
    -> Sandboxed Execution (read-only + allowlisted writes)
      -> Safe Output Validation (guardrail agent checks)
        -> Human Approval (PR review)
```

**Relevance to Claudius:** This is the execution surface where Claudius-generated automation will run. Claudius should be able to generate GitHub Agentic Workflow markdown files and operate as an agent engine within them. The safe-outputs security model is worth adopting for Claudius's own tool execution. [G1, G2, G5]

---

## Comparison Table

| Framework | Language | Stars | Downloads | Architecture | MCP Support | License | Maturity |
|-----------|----------|-------|-----------|-------------|-------------|---------|----------|
| LangGraph | Python | N/A | 36.8M/mo (PyPI) | Graph-based FSM | Via LangChain | MIT | Production |
| CrewAI | Python | 45.3k | N/A | Crews + Flows | Limited | Apache 2.0 | Production |
| MS Agent Framework | Python/.NET | 55.2k* | N/A | Layered + Middleware | Yes | MIT | Pre-GA (Q1 2026) |
| Mastra | TypeScript | 21.8k | 300k+/wk (NPM) | Graph workflows | Yes (bidirectional) | Apache 2.0 | v1.0 (Dec 2025) |
| Pydantic AI | Python | 15.3k | N/A | DI + Type-safe | Yes | MIT | Production |
| Goose | Rust/TS | 32.5k | N/A | MCP-native core | Native | Apache 2.0 | Production |

*AutoGen stars (legacy); MS Agent Framework is new repo

| Protocol | Purpose | Transport | Governance | Adoption |
|----------|---------|-----------|-----------|----------|
| MCP | Agent-to-Tool | JSON-RPC/stdio/SSE | Linux Foundation AAIF | 97M+ monthly downloads |
| A2A | Agent-to-Agent | JSON-RPC/HTTP/SSE/webhooks | Linux Foundation AAIF | 100+ enterprise supporters |

| Platform | Type | Status | Agent Support |
|----------|------|--------|--------------|
| Claude Plugin Marketplace | Distribution | Live | Claude Code |
| GitHub Agentic Workflows | Execution | Technical Preview | Copilot, Claude Code, Codex |
| Mother MCP | Skill Provisioning | Early Stage | Claude, Copilot, Codex, v0 |

---

## Patterns

### Pattern 1: Graph-Based State Machines as Universal Orchestration

LangGraph, Mastra, and Pydantic AI all converge on graph-based state machines as the core orchestration primitive. Nodes represent steps, edges represent transitions (often LLM-decided), and state is persisted between invocations. This pattern has won over sequential pipelines, pure prompt chaining, and blackbox autonomous agents.

### Pattern 2: The Two-Layer Protocol Stack (MCP + A2A)

The industry is converging on MCP for vertical integration (agent-to-tool) and A2A for horizontal integration (agent-to-agent). IBM's ACP merging into A2A under Linux Foundation governance eliminated the last serious competitor. This two-layer stack is becoming the TCP/IP of agent communication.

### Pattern 3: Human-in-the-Loop as First-Class Primitive

Every framework reviewed implements human approval workflows -- not as an afterthought but as a core architectural primitive. LangGraph uses interrupts, CrewAI uses flow control points, Mastra uses suspend/resume, GitHub uses safe-outputs + PR review. The pattern: checkpoint state, pause execution, await human input, resume.

### Pattern 4: Plugin/Skill Packaging as Distribution Mechanism

Anthropic's plugin structure (plugin.json + .mcp.json + commands/ + agents/ + skills/) and Mother MCP's skill directories represent a converging packaging format. Skills are becoming the unit of distribution for agent capabilities.

### Pattern 5: Declarative Over Imperative Agent Definition

CrewAI uses YAML for agent configuration. GitHub Agentic Workflows use Markdown. Mother MCP uses config files. The trend is toward declarative agent definitions that separate "what the agent does" from "how it executes." This lowers the bar for non-developer configuration.

### Pattern 6: Defense-in-Depth Security for Autonomous Agents

GitHub's model (read-only default, safe-outputs whitelist, sandboxed execution, guardrail validation, human approval) represents the gold standard. Every production agent system implements layered security because no single mechanism is sufficient for autonomous code execution.

---

## Recommendations

### R1: Go Framework-Free with MCP-Native Architecture
**Findings:** F4 (Mastra), F8 (Goose), F3 (AutoGen fragmentation)
**Goals:** G2, G4, G5

Claudius should NOT build on Mastra or any existing framework. Rationale:

1. **Mastra is over-generalized.** It targets general AI applications (RAG, multi-provider routing, web UIs). Claudius is specifically a coding assistant augmentation layer. The abstraction mismatch would create unnecessary complexity.
2. **AutoGen's fragmentation is a cautionary tale.** Building on a VC-backed framework couples Claudius to someone else's roadmap and commercial pressures.
3. **Goose validates the alternative.** Building MCP-native with a focused core (Rust in Goose's case, TypeScript in ours) and using MCP as the universal extension mechanism produces a cleaner, more extensible architecture.

Instead, Claudius should build a focused TypeScript core with: graph-based state machine orchestration (steal the pattern, not the framework), MCP as the native extension protocol, and DI-based architecture for testability.

### R2: MCP Compliance is Non-Negotiable; A2A is Strongly Recommended
**Findings:** F6, F7 (MCP+A2A protocols), F8 (Goose MCP-native), F9 (Anthropic plugin marketplace)
**Goals:** G1, G2

MCP is the protocol Claudius must speak fluently -- both as a client (consuming MCP servers for tools) and as a server (exposing Claudius capabilities to other agents). With 97M+ monthly SDK downloads and Anthropic's backing, MCP is the TCP of agent communication.

A2A support should be implemented as a second priority. With 100+ enterprise supporters and NIST standardization efforts, A2A will become required for multi-agent scenarios. The Task lifecycle model (Submitted -> Working -> Input-Required -> Completed) maps naturally to Claudius's spec-driven workflow.

### R3: Adopt Anthropic Plugin Format as Packaging Standard
**Findings:** F9 (Anthropic plugin marketplace), F10 (Mother MCP skill directories)
**Goals:** G1, G4, G5

Claudius features should ship as Claude Code plugins using Anthropic's standard structure (plugin.json + .mcp.json + commands/ + agents/ + skills/). This provides:
- Distribution through the official marketplace (9.2k stars, growing ecosystem)
- Compatibility with enterprise private marketplaces
- A clear packaging contract for community contributions
- Natural integration with Claude Code's existing infrastructure

### R4: Implement Project-Context-Aware Skill Loading
**Findings:** F10 (Mother MCP auto-provisioning), F11 (GitHub Agentic Workflows)
**Goals:** G4, G5

Mother MCP's concept of auto-detecting a project's tech stack and provisioning relevant skills is a gap Claudius can own with superior execution. The current implementation (3 stars) is early and fragile. Claudius should build a robust version that:
- Detects tech stack from package.json, Cargo.toml, go.mod, requirements.txt, etc.
- Automatically configures relevant MCP servers, prompts, and coding conventions
- Integrates with the spec-driven workflow (auto-populate design docs with detected patterns)
- Supports private skill registries for enterprise customization

### R5: Build Graph-Based Orchestration with Durable Execution
**Findings:** F1 (LangGraph), F4 (Mastra), F5 (Pydantic AI durable execution)
**Goals:** G2, G5

Combine LangGraph's graph-based state machine pattern with Pydantic AI's durable execution model, implemented in TypeScript:
- Graph nodes for agent steps (analyze, plan, implement, test, review)
- Persistent state that survives process restarts and failures
- Checkpoint/resume for human-in-the-loop approval at any node
- Type-safe node definitions with Zod validation (TypeScript equivalent of Pydantic)

This directly serves Claudius's spec-driven workflow: each spec phase (requirements -> design -> tasks) is a graph node with mandatory human review transitions.

### R6: Target GitHub Agentic Workflows as an Execution Surface
**Findings:** F11 (GitHub Agentic Workflows)
**Goals:** G1, G5

GitHub Agentic Workflows already support Claude Code as an agent engine. Claudius should optimize for this execution surface:
- Generate workflow markdown files from spec definitions
- Operate as a first-class agent within the sandboxed Actions environment
- Adopt the safe-outputs security model for Claudius's own tool execution
- Build workflow templates for common coding tasks (issue triage, PR review, test generation)

This positions Claudius not just as a CLI tool but as a CI/CD-integrated coding agent.

### R7: Study These Repos for Architecture Patterns
**Findings:** F1-F5, F8
**Goals:** G3

Priority repos for architecture study:

| Repo | What to Study | URL |
|------|--------------|-----|
| Goose | MCP-native agent architecture, Rust/TS hybrid, recipe system | https://github.com/block/goose |
| Mastra | TypeScript workflow engine, MCP bidirectional, suspend/resume | https://github.com/mastra-ai/mastra |
| Pydantic AI | DI system, durable execution, tool validation patterns | https://github.com/pydantic/pydantic-ai |
| LangGraph | Graph state machine implementation, persistence layer | https://github.com/langchain-ai/langgraph |
| Claude Plugins | Plugin packaging standard, marketplace architecture | https://github.com/anthropics/claude-plugins-official |
| Mother MCP | Skill auto-provisioning, registry protocol | https://github.com/dmgrok/mcp_mother_skills |

---

## Open Questions

1. **Mastra as dependency vs. inspiration:** Should Claudius use Mastra's workflow engine (`@mastra/core`) as a library dependency for graph orchestration while building everything else custom? Or is even that coupling too risky?

2. **Plugin-first architecture:** Should Claudius itself be structured as a collection of Claude Code plugins rather than a standalone tool? This maximizes ecosystem compatibility but may limit architectural freedom.

3. **A2A timeline:** When does A2A support become urgent? Current coding agents are mostly single-agent. Multi-agent coding workflows (reviewer agent + coder agent + architect agent) are the future but may not be immediate.

4. **Durable execution in TypeScript:** Pydantic AI's durable execution is built on Python's async infrastructure. What's the equivalent TypeScript implementation? Temporal.io? Custom checkpoint serialization? This needs a dedicated research spike.

5. **Safe-outputs model:** GitHub's safe-outputs security pattern (whitelist of permitted write operations) is elegant. Should Claudius implement this for all tool execution, not just GitHub workflows? What's the performance cost of guardrail validation on every action?

6. **Skill registry governance:** If Claudius implements auto-provisioning (R4), who curates the skill registry? Anthropic's plugin marketplace is curated but slow. Mother MCP's registry is open but unvetted. Is there a middle path?

7. **Protocol evolution risk:** MCP and A2A are both under Linux Foundation governance now, but both are still evolving. How does Claudius insulate itself from breaking protocol changes without falling behind on new capabilities?

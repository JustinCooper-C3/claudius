# Memory, Context Engineering & the Persistence Gap

**Research Cluster Report — 2026-03-06**
**Goals:** G1 (Competitive Landscape), G2 (Architecture Patterns), G3 (Open Source Repos), G4 (Strategies & Secret Sauce), G5 (Gaps Claudius Can Own)

---

## Summary

Persistent, cross-session memory for AI coding agents is the single largest unsolved problem in the agentic tooling space. Every major player — Anthropic, OpenAI, Cursor, Windsurf — ships context management hacks (compaction, summarization, file-based notes) but none have cracked true multi-session memory that survives, evolves, and remains trustworthy across an entire project lifecycle. The research reveals a clear three-tier memory architecture emerging as consensus (working / episodic / semantic), but implementations remain fragmented and benchmarks are immature. Knowledge graphs are gaining traction as the structural backbone for semantic memory, while vector-only RAG is increasingly seen as insufficient. Claudius has a genuine opportunity to own the "memory-native coding agent" position by building a unified memory architecture from day one rather than bolting it on after the fact.

---

## Source Analysis

### Finding 1: The Memory Gap — Persistent Cross-Session Agent Memory Remains Unsolved
**Source:** arxiv.org/abs/2512.13564 (Survey, Dec 2025)

This comprehensive survey establishes the academic taxonomy for agent memory across three lenses:

**Forms of Memory:**
- **Token-level** — raw context window contents; the most common but least durable
- **Parametric** — weights updated via fine-tuning; durable but expensive and inflexible
- **Latent** — compressed representations (embeddings, hidden states); space-efficient but lossy

**Functions of Memory:**
- **Factual** — declarative knowledge ("the database uses PostgreSQL 15")
- **Experiential** — procedural knowledge from past interactions ("last time we refactored auth, the OAuth flow broke")
- **Working** — active scratchpad for current task reasoning

**Five Research Frontiers:**
1. Memory automation — reducing manual curation overhead
2. RL integration — learning what to remember from reward signals
3. Multimodal memory — screenshots, diagrams, audio alongside text
4. Multi-agent memory — shared memory across agent swarms
5. Trustworthiness — preventing memory poisoning, ensuring consistency

**Key Takeaway:** The field explicitly distinguishes agent memory from RAG and context engineering. Most current tools conflate these. The survey confirms that no existing system adequately addresses all three memory functions simultaneously.

**Negative Finding:** The research is notably abstract — benchmarks are fragmented, and the paper itself acknowledges "increasingly fragmented" definitions across the field.

---

### Finding 2: The "Lost in the Middle" Problem and Multi-Tier Memory
**Source:** getmaxim.ai

This practitioner-oriented article identifies the core failure mode: when context windows fill, naive truncation drops information that is still relevant. Models demonstrably perform worse on information positioned in the middle of long contexts compared to the beginning or end.

**Three-Tier Memory Architecture Proposed:**
| Tier | Contents | Retention |
|------|----------|-----------|
| Short-term | Recent conversation turns, verbatim | Current session |
| Medium-term | Compressed summaries of recent sessions | Days to weeks |
| Long-term | Key facts, relationships, project knowledge | Permanent |

**Techniques Cataloged:**
- Dynamic context selection via semantic similarity scoring
- Hierarchical summarization (progressive compression of older segments)
- Role-based filtering (include only context relevant to current agent function)
- Prompt compression (remove redundancy, optimize formatting)
- Embedding-based compression (store as vectors, reconstruct on demand)

**Key Takeaway:** The "attention budget" metaphor is useful — context space is finite and degrades with size. Allocate more budget to short-term memory, selectively inject from longer-term stores.

**Negative Finding:** No benchmarks or metrics provided. The techniques are described conceptually without implementation evidence.

---

### Finding 3: Anthropic's Long-Running Agent Harness — Context Rot
**Source:** anthropic.com/engineering/effective-harnesses-for-long-running-agents

Anthropic's own engineering team identifies two critical failure modes in multi-session agents:

1. **Over-ambition:** The agent tries to one-shot complex tasks, exhausting the context window mid-implementation and leaving half-finished, undocumented work for the next session.
2. **Premature completion:** Later agent instances examine accumulated state and incorrectly declare the project finished.

**Architecture Solution — Two-Agent System:**
- **Initializer Agent:** Creates scaffolding — `init.sh`, `claude-progress.txt`, initial git baseline, expands user prompts into comprehensive specs
- **Coding Agent:** Operates on single features per session, commits with descriptive messages, updates progress docs, runs end-to-end verification before marking complete

**State Preservation Mechanism:** The `claude-progress.txt` file plus git history serves as a cross-session memory bridge. This is essentially a manual episodic memory system — effective but crude.

**Key Takeaway:** Even Anthropic's own harness relies on file-based state persistence (progress files + git logs) rather than a proper memory layer. This confirms the gap is real and unsolved even internally.

**Negative Finding:** Vision capabilities and browser automation remain imperfect. The system struggles with UI edge cases that lack direct automation support.

---

### Finding 4: Anthropic's Context Engineering Playbook
**Source:** anthropic.com/engineering/effective-context-engineering-for-ai-agents

Three core patterns for managing context across extended agent interactions:

**Pattern 1 — Compaction:**
Summarize conversation history when approaching context limits, restart with compressed content. Claude Code's implementation preserves "architectural decisions, unresolved bugs, and implementation details" while removing redundant tool outputs. Critical tradeoff: aggressive compaction risks losing subtle context that matters later. Anthropic recommends tuning on complex agent traces — maximize recall first, then improve precision.

**Pattern 2 — Structured Note-Taking (Agentic Memory):**
Agents persist notes externally and retrieve them when relevant. Example: Claude playing Pokemon maintained "precise tallies across thousands of game steps" using a NOTES.md-style approach. Anthropic released a memory tool in public beta for file-based knowledge persistence.

**Pattern 3 — Sub-Agent Architectures:**
Coordinator agent maintains high-level context; sub-agents handle focused tasks independently. Each sub-agent may use tens of thousands of tokens but returns only a condensed summary. Demonstrated "substantial improvement over single-agent systems on complex research tasks."

**Unifying Principle:** "Find the smallest set of high-signal tokens that maximize the likelihood of your desired outcome."

**Key Takeaway:** These three patterns are complementary, not competing. A production system needs all three: compaction for within-session management, note-taking for cross-session persistence, sub-agents for parallel exploration.

---

### Finding 5: OneContext — Persistent Context Layers
**Source:** supergok.com (OneContext coverage)

OneContext positions itself as "a self-managed persistent context layer that helps AI coding agents remember project history across sessions and devices." Core value proposition:

- Multi-session memory
- Cross-device persistence
- Shared development workflows (team context)

**Architecture Approach:** Dedicated persistence layer external to the agent, rather than embedding context in prompts. The system maintains project-specific information independently and bridges disconnected agent interactions.

**Key Takeaway:** OneContext validates the market need — a standalone context persistence product exists because no coding agent has solved this natively. However, the product appears early-stage with limited technical detail publicly available.

**Negative Finding:** Almost no technical architecture details, benchmarks, or metrics available. The product may be more vision than implementation at this point.

---

### Finding 6: Mem0 — Universal Memory Layer
**Source:** github.com/mem0ai/mem0

**Project Vitals:** 48.9k stars, 5.4k forks, 254 contributors, Apache 2.0, v1.0.5 (March 2026)

**Performance Claims (LOCOMO benchmark):**
- +26% accuracy vs OpenAI's memory
- 91% faster responses vs full-context inclusion
- 90% lower token usage vs context-stuffing

**Three-Level Memory:**
| Level | Scope |
|-------|-------|
| User-level | Persistent preferences and historical patterns |
| Session-level | Contextual information within conversation threads |
| Agent-level | State management for autonomous systems |

**API Surface:**
```
memory.search(query, user_id, limit)  # Retrieve relevant memories
memory.add(messages, user_id)         # Create new memory entries
```

The API accepts conversation histories and automatically extracts memorable information via LLM analysis. Default extraction model: `gpt-4.1-nano-2025-04-14`.

**Integration Ecosystem:** LangGraph, CrewAI, Chrome extension, Vercel AI SDK. Dual Python + TypeScript SDKs.

**Architecture Decisions:**
- Pluggable components (vector stores, LLMs, storage backends)
- LLM-powered memory extraction (not rule-based)
- Separate hosted and self-hosted deployment paths

**Key Takeaway:** Mem0 is the most mature open-source memory layer available. The 26% accuracy improvement over OpenAI validates selective memory retrieval over context-stuffing. However, it depends on an external LLM for memory extraction — adding latency, cost, and a potential failure point.

**Negative Finding:** Mem0 is general-purpose, not optimized for coding workflows. It lacks code-aware memory (AST understanding, dependency graphs, test coverage context). The reliance on an external LLM for extraction means memory quality is bounded by that model's capability.

---

### Finding 7: Letta V1 — MemGPT Rearchitected
**Source:** letta.com/blog/letta-v1-agent

Letta V1 represents a significant departure from the original MemGPT, which pioneered the concept of LLM-managed virtual memory.

**Key Architectural Shift:**

| Aspect | Original MemGPT | Letta V1 |
|--------|-----------------|----------|
| Tool calling | Required for everything | Optional |
| Reasoning | Prompted via schema hacks | Native model reasoning tokens |
| Control flow | Schema-based (heartbeats) | LLM-native patterns |
| Message generation | Via `send_message` tool | Direct assistant output |

**Design Philosophy:** Stay "in-distribution" with frontier models. Agent architectures should converge to match the patterns models were trained on, rather than forcing models into unnatural workflows.

**Memory Handling:** Shifted from tool-based memory operations to leveraging native reasoning capabilities of GPT-5 and Claude 4.5 Sonnet. The system uses encrypted reasoning tokens across providers.

**Key Takeaway:** Letta's evolution validates that memory management should align with model capabilities rather than fighting them. As models get better at reasoning, the memory architecture should become simpler, not more complex.

**Negative Finding:** Non-reasoning models cannot generate explicit reasoning chains in this architecture. Encrypted reasoning from closed APIs prevents developer inspection. The original MemGPT's more explicit memory management may actually be more debuggable.

---

### Finding 8: GraphRAG + Graphiti — Knowledge Graphs as Memory Primitive
**Source:** falkordb.com (Graphiti + FalkorDB + MCP integration)

**Core Argument:** Vector-only RAG cannot reliably recover structured relationships across conversations. Knowledge graphs preserve explicit relationships and multi-hop connections, making memory queryable and debuggable rather than probabilistic.

**Three-Layer Architecture:**
1. **MCP Client** (e.g., Claude Desktop)
2. **Graphiti MCP Server** — converts conversations into knowledge graphs with `group_id`-based multi-tenancy
3. **FalkorDB** — graph database as default store

**Graphs vs. Vectors:**

| Concern | Vector-Only Problem | Graph Solution |
|---------|---------------------|----------------|
| Relationship queries | Semantic similarity only | Explicit multi-hop traversal |
| Memory drift | Facts disappear between sessions | Persistent queryable state |
| Tenant isolation | Prompt-level hacks | `group_id` namespacing at storage layer |
| Debuggability | Probabilistic embeddings | Inspectable nodes and edges |

**When Graphs Win:** Reconciling facts across time, querying relationships (not just similarity), debugging failures, enforcing tenant boundaries.

**Key Takeaway:** Knowledge graphs are the right primitive for semantic memory (long-term project knowledge). Vectors are fine for similarity search but fail at structural queries. A hybrid approach — vectors for fuzzy retrieval, graphs for structured relationships — is the emerging best practice.

**Negative Finding:** No specific latency benchmarks provided despite claims of "low-latency retrieval." Graph construction from unstructured conversation is itself an LLM-dependent process with its own accuracy limitations.

---

### Finding 9: Context Engineering Patterns for Coding Agents (Martin Fowler)
**Source:** martinfowler.com

**Context Loading Taxonomy:**

| Mechanism | Control Level | Example |
|-----------|--------------|---------|
| LLM-decided | Agent autonomy | Skills, MCP servers |
| Human-controlled | Explicit | Slash commands (deprecated in Claude Code) |
| Deterministic | Lifecycle hooks | File edit triggers, pre-commit hooks |

**Claude Code's Implementation (as of Jan 2026):**
- `CLAUDE.md` files for persistent project conventions
- Modular rules scoped to file types
- Skills for lazy-loading domain-specific resources
- Sub-agents for isolated specialized tasks
- Hooks for lifecycle-triggered automation

**Critical Caveat:** "There are no unit tests for context engineering." The author warns against an "illusion of control" — context engineering increases success probability but cannot ensure specific outcomes.

**Key Takeaway:** Context engineering is the current state of the art, but it is fundamentally a mitigation strategy, not a solution. It optimizes what goes into the context window but does not solve the persistence problem. The field needs to move beyond context engineering toward true memory systems.

---

## Comparison Table

| System/Approach | Memory Tiers | Persistence | Code-Aware | Graph Support | Open Source | Production Ready |
|----------------|-------------|-------------|------------|---------------|-------------|-----------------|
| Claude Code (compaction + CLAUDE.md) | 1 (working) | File-based | Partial | No | No | Yes |
| Mem0 | 3 (user/session/agent) | DB-backed | No | Optional | Yes (Apache 2.0) | Yes |
| Letta/MemGPT | 2 (core/archival) | DB-backed | No | No | Yes | Yes |
| Graphiti + FalkorDB | 1 (semantic) | Graph DB | No | Yes (core) | Yes | Beta |
| OneContext | Unknown | Cloud | Unknown | Unknown | No | Early |
| Anthropic Harness | 1 (file-based) | Git + files | Partial | No | No | Internal |
| Custom (RAG + vectors) | 1-2 | Vector DB | Configurable | No | Varies | Varies |

**No existing system combines all three memory tiers with code-awareness and graph-backed semantic memory.** This is the gap.

---

## Patterns

### Pattern 1: Three-Tier Memory Architecture (Consensus Emerging)
Multiple sources converge on a three-tier model:

```
Working Memory (active context window)
    |
    v  compaction / note-taking
Episodic Memory (session summaries, decision logs, what happened)
    |
    v  extraction / graph construction
Semantic Memory (project knowledge graph, facts, relationships)
```

- **Working Memory** is the context window itself — managed via compaction (Finding 4), attention budgets (Finding 2), and sub-agent isolation (Finding 4).
- **Episodic Memory** captures what happened — session summaries, decisions made, bugs encountered, approaches tried and failed. Anthropic's `claude-progress.txt` (Finding 3) and Mem0's session-level memory (Finding 6) are implementations.
- **Semantic Memory** captures what is true — project architecture, dependency relationships, coding conventions, team preferences. Knowledge graphs (Finding 8) are the natural representation.

### Pattern 2: LLM-Powered Memory Extraction
Both Mem0 (Finding 6) and Graphiti (Finding 8) use LLMs to extract memorable information from conversations. This is more flexible than rule-based extraction but introduces:
- Latency (extra LLM call per memory operation)
- Cost (token usage for extraction)
- Quality ceiling (bounded by extraction model capability)
- Non-determinism (same conversation may produce different memories)

### Pattern 3: File-Based Memory as Bridge
Multiple systems use files as the memory persistence mechanism: `CLAUDE.md` (Finding 9), `claude-progress.txt` (Finding 3), `NOTES.md` (Finding 4). This pattern is simple and debuggable but does not scale to complex projects with hundreds of relevant facts.

### Pattern 4: Sub-Agent Isolation for Context Efficiency
Sub-agents explore extensively (tens of thousands of tokens) but return only condensed summaries (Finding 4). This effectively multiplies the available context budget by N agents while keeping the coordinator's context clean.

### Pattern 5: Align Memory Architecture with Model Capabilities
Letta V1's key lesson (Finding 7): do not fight the model. As models gain native reasoning, the memory system should leverage those capabilities rather than reimplementing them through tool-call hacks. Memory operations should feel natural to the model, not forced through schema tricks.

---

## Recommendations

### R1: Build a Three-Tier Memory Architecture from Day One
**Findings:** 1, 2, 4, 6 | **Goals:** G2, G5

Design Claudius with explicit working, episodic, and semantic memory tiers as a core architectural primitive, not an afterthought. No competitor has shipped this as a unified, code-aware system. The architecture:

**Working Memory (Tier 1):**
- The active context window
- Managed via intelligent compaction (Finding 4, Pattern 1)
- Automatic eviction of low-signal content (tool outputs, repetitive diffs)
- Budget allocation: reserve space for high-priority items (current task spec, relevant code, recent errors)

**Episodic Memory (Tier 2):**
- Session summaries generated at compaction boundaries
- Decision logs: what was decided, why, what alternatives were considered
- Failure logs: what was tried and failed (critical for avoiding repeat mistakes)
- Stored as structured documents with timestamps, tags, and relevance scores
- Retrieval: semantic search + recency weighting
- Implementation: SQLite or embedded DB with full-text search, augmented by vector embeddings for similarity queries

**Semantic Memory (Tier 3):**
- Project knowledge graph: entities (files, functions, modules, APIs, dependencies) and relationships (imports, calls, tests, owns)
- Coding conventions and team preferences (extracted from CLAUDE.md + observed patterns)
- Architecture facts: "service A calls service B via gRPC," "auth uses JWT with RS256"
- Implementation: Lightweight graph store (consider FalkorDB or an embedded alternative like Kuzu)
- Updated incrementally as the agent works, not batch-rebuilt

### R2: Use Hybrid Retrieval — Vectors + Graphs
**Findings:** 6, 8 | **Goals:** G2, G4

Vector-only retrieval fails at structural queries (Finding 8). Pure graph queries miss fuzzy semantic matches. Combine both:

- **Vector index** over episodic memory for "what past sessions are relevant to this task?"
- **Graph queries** over semantic memory for "what modules depend on this service?" and "what conventions apply to TypeScript files?"
- **Fusion ranking** that weights both signals to produce the final context injection

This hybrid approach is more work than either alone but addresses the failure modes of each.

### R3: Make Memory Code-Aware
**Findings:** 6, 8, 9 | **Goals:** G4, G5

No existing memory system (Mem0, Letta, Graphiti) understands code structure. Claudius should build memory that knows about:

- AST-level entities (functions, classes, modules, imports)
- Dependency relationships (package.json, import graphs)
- Test coverage mapping (which tests cover which code)
- Build/CI context (what failed in the last CI run and why)
- Git history patterns (who changed what, when, and the commit messages explaining why)

This is the single largest differentiator available. Generic memory systems treat code as text. A code-aware memory system treats code as a structured artifact with known relationships.

### R4: Implement Automatic Memory Extraction with Quality Controls
**Findings:** 1, 6, 7 | **Goals:** G2, G4

Follow Mem0's pattern (Finding 6) of LLM-powered memory extraction, but add quality controls:

- **Extraction prompt tuning:** Optimize specifically for coding-relevant facts (not general conversation)
- **Confidence scoring:** Each extracted memory gets a confidence score; low-confidence items require human confirmation
- **Contradiction detection:** When a new memory contradicts an existing one, flag it for resolution rather than silently overwriting
- **Decay and reinforcement:** Memories accessed frequently gain weight; unused memories decay (but never delete — archive instead)
- **Audit trail:** Every memory records its source (which session, which conversation turn, which files were open)

### R5: Ship Memory as a Debuggable, Inspectable System
**Findings:** 3, 7, 8 | **Goals:** G4, G5

A major failure mode across competitors is opaque memory. Users cannot inspect what the agent "knows" or correct mistakes. Claudius should provide:

- A `memory inspect` command showing the current state of all three tiers
- A `memory search <query>` command for querying what the agent remembers
- A `memory correct <id> <correction>` command for human-in-the-loop fixes
- A visual graph browser for the semantic memory tier (future, but design for it now)
- Memory diff on compaction: show the user what was preserved and what was evicted

Letta V1's move to encrypted reasoning (Finding 7) is a cautionary tale — when users cannot see the agent's state, trust erodes. Transparency is a feature.

### R6: Leverage Sub-Agent Architecture for Context Multiplication
**Findings:** 3, 4 | **Goals:** G2, G4

Adopt Anthropic's sub-agent pattern (Finding 4) but integrate it with the memory system:

- Sub-agents inherit relevant episodic and semantic memory from the coordinator
- Sub-agent results are automatically extracted into episodic memory
- The coordinator maintains a "delegation log" in episodic memory: what was delegated, to whom, what came back
- Sub-agents can query the shared semantic memory graph but write to their own isolated episodic store, merged on completion

### R7: Study and Extend These Open Source Repos
**Findings:** 6, 7, 8 | **Goal:** G3

| Repo | What to Study | URL |
|------|--------------|-----|
| Mem0 | Memory extraction pipeline, LOCOMO benchmark integration, pluggable architecture | github.com/mem0ai/mem0 |
| Letta | Agent loop design, memory tier management, model alignment patterns | github.com/letta-ai/letta |
| Graphiti | Conversation-to-graph extraction, MCP integration, multi-tenancy | github.com/getzep/graphiti |
| FalkorDB | Graph storage performance, GraphRAG patterns | github.com/FalkorDB/FalkorDB |
| Kuzu | Embedded graph DB (potential lightweight alternative to FalkorDB) | github.com/kuzudb/kuzu |

---

## Concrete Memory Architecture Proposal for Claudius

```
┌─────────────────────────────────────────────────────┐
│                   AGENT CONTEXT                      │
│  ┌──────────────┐  ┌─────────────┐  ┌────────────┐ │
│  │ System Prompt │  │ Task Context│  │ Code Lens  │ │
│  │ + CLAUDE.md   │  │ (from specs)│  │ (open files│ │
│  │               │  │             │  │  AST, deps)│ │
│  └──────────────┘  └─────────────┘  └────────────┘ │
│                    WORKING MEMORY                    │
│            (managed via compaction)                   │
└────────────┬────────────────────────────┬───────────┘
             │ on compaction              │ on query
             v                            v
┌────────────────────────┐  ┌─────────────────────────┐
│    EPISODIC MEMORY     │  │    SEMANTIC MEMORY       │
│                        │  │                          │
│  Session summaries     │  │  Project knowledge graph │
│  Decision logs         │  │    - Entities: files,    │
│  Failure logs          │  │      functions, modules, │
│  What was tried        │  │      APIs, services      │
│  Delegation records    │  │    - Relationships:      │
│                        │  │      imports, calls,     │
│  Storage: SQLite +     │  │      tests, depends-on   │
│  vector embeddings     │  │                          │
│                        │  │  Conventions & prefs     │
│  Retrieval: semantic   │  │  Architecture facts      │
│  search + recency      │  │                          │
│  weighting             │  │  Storage: embedded       │
│                        │  │  graph DB (Kuzu/FalkorDB)│
│                        │  │                          │
│                        │  │  Retrieval: graph queries │
│                        │  │  + vector similarity      │
└────────────────────────┘  └─────────────────────────┘
             │                            │
             └──────────┬─────────────────┘
                        v
              ┌──────────────────┐
              │  MEMORY MANAGER  │
              │                  │
              │  - Extraction    │
              │    (LLM-powered) │
              │  - Contradiction │
              │    detection     │
              │  - Decay &       │
              │    reinforcement │
              │  - Audit trail   │
              │  - User inspect  │
              │    & correct     │
              └──────────────────┘
```

**Data Flow:**
1. Agent works within Working Memory (context window)
2. On compaction trigger, the Memory Manager extracts episodic records (session summary, decisions, failures) and semantic facts (new entities, relationships, convention observations)
3. On new session start, the Memory Manager hydrates Working Memory with relevant episodic context (recent sessions, related past work) and semantic context (project graph subset relevant to current task)
4. On query, the Memory Manager performs hybrid retrieval (vector similarity over episodes + graph traversal over semantic store) and injects results into Working Memory
5. Users can inspect, search, and correct memories at any time

**What Makes This Different from Competitors:**
- **Code-aware:** Semantic memory understands AST entities, not just text blobs
- **Three tiers unified:** Not three separate systems bolted together
- **Debuggable:** Every memory has provenance, every eviction is logged
- **Hybrid retrieval:** Vectors for fuzzy matching + graphs for structural queries
- **Decay with audit:** Memories age but never silently vanish

---

## Open Questions

1. **Extraction model selection:** Should Claudius use the same model for memory extraction as for coding tasks, or a smaller/faster model (a la Mem0's gpt-4.1-nano)? Tradeoff: quality vs latency/cost.

2. **Memory consistency across branches:** When a developer works on multiple git branches, should episodic and semantic memory be branch-aware? A fact learned on `feature-x` may not apply to `main`. No existing system handles this.

3. **Team memory vs individual memory:** OneContext (Finding 5) highlights cross-device and team workflows. Should Claudius support shared semantic memory across team members? What about conflicting conventions between developers?

4. **Memory bootstrapping:** How does the system build initial semantic memory for an existing large codebase? Static analysis can seed the graph, but how much LLM-powered analysis is needed, and what is the cost?

5. **Contradiction resolution policy:** When new information conflicts with existing memory (e.g., "we use REST" vs "we migrated to gRPC"), who decides — the agent, the user, or a policy? Finding 1's trustworthiness frontier is directly relevant.

6. **Compaction fidelity measurement:** Anthropic (Finding 4) recommends tuning compaction prompts but provides no metric for measuring fidelity. How do you know if compaction lost something important? This may require a compaction benchmark specific to coding tasks.

7. **Graph schema design:** What is the right ontology for a coding project knowledge graph? Too rigid and it cannot capture novel patterns; too loose and queries become meaningless. This needs iterative design informed by real usage.

8. **Privacy and security:** Memory persistence raises questions about sensitive data (API keys, credentials, internal architecture details) being stored in the memory layer. What sanitization is needed?

9. **Memory portability:** Can memories be exported/imported when switching between coding agents or sharing project context with a new team member? No standard format exists.

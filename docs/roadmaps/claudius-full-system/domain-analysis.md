# Claudius Full System -- Domain Analysis

> Technical deep-dive for spec writers. Maps the architectural domains, entities, relationships, and data flows needed to deliver the full Claudius platform.

---

## Domain Map

```
                          +------------------+
                          |   CLI / TUI      |
                          |   (Workspace)    |
                          +--------+---------+
                                   |
                    +--------------+--------------+
                    |                             |
           +-------v--------+          +---------v--------+
           | Session Manager |          | Account Manager  |
           | (lifecycle,     |          | (profiles, usage,|
           |  persistence,   |          |  cost tracking)  |
           |  recovery)      |          +------------------+
           +-------+--------+
                   |
        +----------+----------+
        |                     |
+-------v--------+    +------v---------+
| Agent Loop     |    | Summarizer     |
| (TAOR, tool    |    | (Haiku sidecar,|
|  dispatch,     |    |  checkpoints)  |
|  model router) |    +----------------+
+---+----+-------+
    |    |
    |    +---------------------------+
    |                                |
+---v-----------+          +--------v---------+
| MCP Layer     |          | Memory System    |
| (client,      |          | (working,        |
|  server,      |          |  episodic,       |
|  protocol     |          |  semantic)       |
|  abstraction) |          +--------+---------+
+---------------+                   |
                            +-------v---------+
                            | Knowledge Graph |
                            | (entities,      |
                            |  relationships, |
                            |  conventions)   |
                            +-----------------+

+-------------------+      +-------------------+
| Workflow Engine   |      | Research Engine    |
| (DAG execution,   |<---->| (scout/dive/      |
|  gates, artifacts, |     |  synthesize,      |
|  templates)       |      |  citations)       |
+---+--------+------+      +-------------------+
    |        |
    |        +---------------------------+
    |                                    |
+---v-----------+          +------------v------+
| Spec Compiler |          | Persona Engine     |
| (spec->topology,|        | (reasoning lenses, |
|  dispatch)     |         |  perspective       |
+----------------+         |  orchestration)    |
                           +----------+--------+
                                      |
                           +----------v--------+
                           | Review Agents     |
                           | (code, security,  |
                           |  compliance, UX)  |
                           +-------------------+

+-------------------+      +-------------------+
| Git Orchestrator  |      | Plugin System     |
| (worktrees,       |      | (manifest, lifecycle,|
|  branches, PRs,   |      |  sandboxing,       |
|  conflict detect) |      |  extension points) |
+-------------------+      +-------------------+

+-------------------+      +-------------------+
| Reliability       |      | Integrations      |
| (circuit breakers,|      | (notifications,   |
|  recovery, health)|      |  webhooks, CI/CD) |
+-------------------+      +-------------------+

+-------------------+
| Project Onboarding|
| (auto-index,      |
|  conventions,     |
|  cross-project)   |
+-------------------+
```

---

## Domain: Agent Loop

The thin core. Everything passes through here but nothing complex lives here.

### Entities

| Entity | Key Fields | Description |
|--------|-----------|-------------|
| `AgentLoop` | id, sessionId, status, turnCount, model | Single execution loop instance |
| `Turn` | id, loopId, type (think/act/observe), content, timestamp, tokenCount | One step in the TAOR cycle |
| `ToolCall` | id, turnId, toolName, input, output, duration, status | A tool invocation within an act step |
| `ModelConfig` | provider, model, temperature, maxTokens, systemPrompt | Configuration for a model call |

### Relationships

- AgentLoop belongs to Session (1:1 active, many historical)
- Turn belongs to AgentLoop (ordered sequence)
- ToolCall belongs to Turn (1:many per act step)
- AgentLoop uses ModelConfig (switchable per turn via model router)

### Expected Operations

| Operation | Trigger | Input | Output |
|-----------|---------|-------|--------|
| `startLoop` | Session creation / resume | SessionId, ModelConfig | AgentLoop instance |
| `executeTurn` | User message or auto-continue | Message or observation | Turn result |
| `dispatchTool` | LLM requests tool use | ToolCall spec | ToolCall result |
| `switchModel` | Model router decision | New ModelConfig | Updated loop config |
| `terminateLoop` | Session end, error, or circuit breaker | Reason | Final state |

### File Structure Preview

```
src/core/agent-loop/
  agent-loop.ts          # TAOR loop implementation
  turn.ts                # Turn execution logic
  tool-dispatcher.ts     # Tool call routing
  model-router.ts        # Model selection logic
  types.ts               # AgentLoop, Turn, ToolCall types
  tokens.ts              # DI tokens
  __tests__/
```

---

## Domain: MCP Layer

Protocol abstraction between Claudius internals and MCP/A2A implementations.

### Entities

| Entity | Key Fields | Description |
|--------|-----------|-------------|
| `McpClient` | id, serverUri, capabilities, status | Connection to an external MCP server |
| `McpServer` | id, port, exposedTools, status | Claudius acting as MCP server |
| `McpTool` | name, description, inputSchema, handler | A registered tool (local or remote) |
| `ToolRegistry` | tools (Map) | Central registry of all available tools |

### Relationships

- McpClient connects to external tool servers (1:many)
- McpServer exposes Claudius tools (1:1 per Claudius instance)
- ToolRegistry aggregates tools from local registration + McpClient discovery
- AgentLoop.dispatchTool resolves through ToolRegistry

### Expected Operations

| Operation | Trigger | Input | Output |
|-----------|---------|-------|--------|
| `connectServer` | Config or plugin install | Server URI, auth | McpClient connection |
| `discoverTools` | On connect or refresh | McpClient | Tool[] |
| `registerTool` | DI bootstrap or plugin load | McpTool definition | Registration confirmation |
| `exposeAsServer` | Startup config | Tools to expose | McpServer instance |
| `invokeTool` | Tool dispatch | Tool name, input | Tool output |

### File Structure Preview

```
src/core/mcp/
  mcp-client.ts          # MCP client implementation
  mcp-server.ts          # MCP server implementation
  tool-registry.ts       # Unified tool registry
  protocol-adapter.ts    # Abstraction over MCP versions
  types.ts
  tokens.ts
  __tests__/
```

---

## Domain: Session Manager

Lifecycle management for conversations with continuous persistence and crash recovery.

### Entities

| Entity | Key Fields | Description |
|--------|-----------|-------------|
| `Session` | id, projectPath, status, accountId, createdAt, lastActiveAt | A conversation session |
| `SessionState` | sessionId, conversationHistory, fileContext, toolState, activeTask, summary, badge | Full persisted state |
| `SessionCheckpoint` | id, sessionId, stateSnapshot, timestamp | Point-in-time state snapshot |
| `Badge` | type (needsInput/processing/idle/error/complete), since | Visual status indicator |

### Relationships

- Session has one active SessionState (continuously persisted)
- Session has many SessionCheckpoints (for rollback)
- Session belongs to Account (via accountId)
- Session has one active AgentLoop
- Session has one current Summary (from Summarizer)

### Expected Operations

| Operation | Trigger | Input | Output |
|-----------|---------|-------|--------|
| `createSession` | User action | ProjectPath, AccountId | Session |
| `persistState` | Continuous (debounced) | SessionState | Disk write confirmation |
| `createCheckpoint` | Task completion, error, manual | SessionId | SessionCheckpoint |
| `detectOrphans` | Startup | Scan state directory | OrphanedSession[] |
| `recoverSession` | User selects orphan | SessionId | Restored Session |
| `updateBadge` | Status change | SessionId, Badge | Badge update event |

### File Structure Preview

```
src/core/session/
  session-manager.ts     # Lifecycle orchestration
  session-state.ts       # State shape and serialization
  persistence.ts         # Disk I/O, debouncing, corruption detection
  recovery.ts            # Orphan detection, recovery UI
  types.ts
  tokens.ts
  __tests__/
```

---

## Domain: Workspace (CLI/TUI)

The user-facing shell that presents sessions, workflows, and dashboards.

### Entities

| Entity | Key Fields | Description |
|--------|-----------|-------------|
| `Workspace` | id, tabs, activeTabId, layout | Top-level workspace container |
| `Tab` | id, sessionId, label, badge, position | A tab referencing a session |
| `SplitView` | id, panes[], orientation | Multi-pane layout |
| `ResumePanel` | sessionId, summary, badge, lastActive | Shown on tab switch |

### Relationships

- Workspace contains many Tabs (ordered)
- Tab references one Session
- SplitView contains multiple Tabs
- ResumePanel is generated from Session + Summary

### Expected Operations

| Operation | Trigger | Input | Output |
|-----------|---------|-------|--------|
| `openTab` | User action | SessionId or new session params | Tab |
| `switchTab` | User navigation | TabId | ResumePanel display |
| `closeTab` | User action | TabId | Tab removal (session persists) |
| `splitView` | User action | TabIds, orientation | SplitView |
| `detachTab` | User action | TabId | New window |
| `renderDashboard` | Active view update | Workspace state | TUI render |

### File Structure Preview

```
src/features/workspace/
  workspace.ts           # Workspace state management
  tab-manager.ts         # Tab CRUD and navigation
  split-view.ts          # Multi-pane layout
  resume-panel.ts        # Summary display on tab switch
  renderer.ts            # TUI rendering
  keybindings.ts         # Keyboard navigation
  types.ts
  tokens.ts
  __tests__/
```

---

## Domain: Summarizer

Cheap model calls for checkpoint summaries.

### Entities

| Entity | Key Fields | Description |
|--------|-----------|-------------|
| `Summary` | id, sessionId, done, decided, next, timestamp, triggerEvent | Three-beat summary |
| `SummaryConfig` | triggers[], model, maxTokens | Per-session summarization config |

### Relationships

- Summary belongs to Session (many per session, one "current")
- Summary is triggered by checkpoint events (task complete, error, idle, manual)
- Summary is consumed by ResumePanel and Session metadata

### Expected Operations

| Operation | Trigger | Input | Output |
|-----------|---------|-------|--------|
| `generateSummary` | Checkpoint event | SessionId, recent context, trigger type | Summary |
| `getCurrentSummary` | Tab switch, dashboard | SessionId | Latest Summary |
| `getSummaryHistory` | User request | SessionId | Summary[] |

### File Structure Preview

```
src/features/summarizer/
  summarizer.ts          # Summary generation orchestration
  summary-prompt.ts      # Prompt template for Done/Decided/Next
  types.ts
  tokens.ts
  __tests__/
```

---

## Domain: Memory System

Three-tier memory with code awareness.

### Entities

| Entity | Key Fields | Description |
|--------|-----------|-------------|
| `WorkingMemory` | sessionId, contextWindow, compactionHistory, healthScore | Active context management |
| `EpisodicMemory` | id, sessionId, content, embedding, timestamp, tags | Searchable session history |
| `SemanticEntity` | id, type (file/function/class/module/decision/convention), name, attributes | Knowledge graph node |
| `SemanticRelation` | sourceId, targetId, type (imports/extends/implements/depends/decided), confidence | Knowledge graph edge |
| `MemoryQuery` | query, tiers[], filters, limit | Cross-tier retrieval request |
| `MemoryHealth` | tier, metrics (size, staleness, contradictions, confidence) | Per-tier health status |

### Relationships

- WorkingMemory is 1:1 with active Session
- EpisodicMemory entries belong to Sessions (many per session)
- SemanticEntity/SemanticRelation form the knowledge graph (project-scoped)
- MemoryQuery spans all three tiers
- Memory feeds into Agent Loop (context), Research Engine (sources), Project Onboarding (knowledge base)

### Expected Operations

| Operation | Trigger | Input | Output |
|-----------|---------|-------|--------|
| `compactContext` | Context window pressure | WorkingMemory | Compacted context + extracted episodic entries |
| `storeEpisodic` | Session checkpoint, compaction | Content, metadata | EpisodicMemory entry |
| `extractEntities` | Code analysis, conversation | Source content | SemanticEntity[], SemanticRelation[] |
| `queryMemory` | Agent loop, research, user | MemoryQuery | Ranked results across tiers |
| `detectContradictions` | On write | New entity/relation | Contradiction[] or confirmation |
| `pruneStale` | Scheduled or manual | Staleness threshold | Removed entries |
| `shareAcrossProjects` | Opt-in config | Source project, target project, categories | Shared knowledge subset |

### File Structure Preview

```
src/core/memory/
  working-memory.ts      # Context window management
  episodic/
    episodic-store.ts    # SQLite-backed session history
    embedding.ts         # Vector embedding generation
    retrieval.ts         # Similarity search
  semantic/
    knowledge-graph.ts   # Graph DB operations (Kuzu)
    entity-extractor.ts  # AST and conversation entity extraction
    graph-query.ts       # Structural queries
  memory-router.ts       # Cross-tier query orchestration
  health-monitor.ts      # Memory health metrics
  types.ts
  tokens.ts
  __tests__/
```

---

## Domain: Workflow Engine

DAG-based workflow execution.

### Entities

| Entity | Key Fields | Description |
|--------|-----------|-------------|
| `Workflow` | id, name, status, nodes[], edges[], createdAt | A workflow definition + runtime state |
| `WorkflowNode` | id, workflowId, type, status, agentConfig, gateType, artifacts[] | A step in the DAG |
| `WorkflowEdge` | sourceNodeId, targetNodeId, condition | Dependency between nodes |
| `Artifact` | id, nodeId, type, path, content, metadata | Output of a node, input to downstream |
| `Gate` | nodeId, type (auto/review/manual), status, decision, reasoning | Control point |
| `WorkflowTemplate` | id, name, description, nodes[], edges[] | Reusable workflow pattern |
| `DecisionLog` | id, nodeId, gateId, decision, reasoning, timestamp | Audit trail |

### Relationships

- Workflow contains many WorkflowNodes connected by WorkflowEdges (DAG)
- WorkflowNode produces Artifacts consumed by downstream nodes
- WorkflowNode has a Gate controlling progression
- Workflow can be created from WorkflowTemplate
- WorkflowNode can run an AgentLoop (via agent assignment)
- DecisionLog records auto-gate decisions for audit

### Expected Operations

| Operation | Trigger | Input | Output |
|-----------|---------|-------|--------|
| `createWorkflow` | User or spec compiler | Template or custom definition | Workflow |
| `executeNode` | Dependency resolution | NodeId | Node result + artifacts |
| `evaluateGate` | Node completion | Gate, artifacts | Proceed / pause / block |
| `pauseWorkflow` | User or error | WorkflowId | Paused state |
| `resumeWorkflow` | User | WorkflowId, optional modified plan | Resumed execution |
| `rewindToNode` | User | WorkflowId, NodeId | State rolled back |
| `saveAsTemplate` | User | WorkflowId | WorkflowTemplate |

### File Structure Preview

```
src/core/workflow/
  workflow-engine.ts     # DAG execution engine
  node-executor.ts       # Individual node execution
  gate-evaluator.ts      # Gate logic (auto/review/manual)
  artifact-manager.ts    # Artifact storage and flow
  dependency-resolver.ts # Topological sort, parallel dispatch
  template-manager.ts    # Save/load workflow templates
  decision-logger.ts     # Audit trail
  types.ts
  tokens.ts
  __tests__/
```

---

## Domain: Spec Compiler

Converts specs into coordination topologies.

### Entities

| Entity | Key Fields | Description |
|--------|-----------|-------------|
| `ParsedSpec` | specPath, tasks[], dependencies[], constraints[] | Structured spec content |
| `CoordinationTopology` | workflowId, taskMappings[], mergeStrategy, delegationLevels | Compiled dispatch plan |
| `TaskMapping` | specTaskId, workflowNodeId, delegationLevel, fileScope | Task-to-node binding |
| `DelegationLevel` | level (conservative/moderate/autonomous), criteria | Per-task autonomy |

### Relationships

- ParsedSpec is extracted from spec files (requirements.md, design.md, tasks.md)
- CoordinationTopology creates a Workflow via the Workflow Engine
- TaskMapping binds spec tasks to workflow nodes
- DelegationLevel is encoded per-task in the spec

### Expected Operations

| Operation | Trigger | Input | Output |
|-----------|---------|-------|--------|
| `parseSpec` | User command or workflow node | Spec directory path | ParsedSpec |
| `compileTopology` | After parsing | ParsedSpec | CoordinationTopology |
| `dispatchTopology` | After compilation | CoordinationTopology | Running Workflow |
| `recompile` | Spec modification | Updated spec + running workflow | Modified topology |

### File Structure Preview

```
src/features/spec-compiler/
  spec-parser.ts         # Extract tasks, deps, constraints from markdown
  topology-compiler.ts   # Generate coordination DAG
  delegation-analyzer.ts # Infer delegation levels per task
  merge-strategy.ts      # Detect file overlap, choose serialization
  types.ts
  tokens.ts
  __tests__/
```

---

## Domain: Persona Engine

Composable reasoning lenses.

### Entities

| Entity | Key Fields | Description |
|--------|-----------|-------------|
| `Persona` | id, name, domain, priorities[], criteria[], blindSpots[], promptTemplate | A reasoning lens definition |
| `PersonaPass` | id, personaId, artifactId, verdict, findings[], reasoning | Result of a persona reviewing an artifact |
| `ConsensusGate` | personaPasses[], requiredApprovals, status | Multi-perspective decision point |
| `DissentRecord` | personaPassId, overrideReason, overriddenBy | Logged minority opinion |

### Relationships

- Persona is independent (library of available lenses)
- PersonaPass links a Persona to an Artifact with a verdict
- ConsensusGate collects PersonaPasses and evaluates consensus
- DissentRecord preserves overruled PersonaPasses
- Persona can be stacked (composite persona from multiple base personas)

### Expected Operations

| Operation | Trigger | Input | Output |
|-----------|---------|-------|--------|
| `loadPersona` | Workflow node setup | PersonaId or inline definition | Persona |
| `executePass` | Workflow gate | Persona, Artifact, ModelConfig | PersonaPass |
| `evaluateConsensus` | All passes complete | PersonaPass[] | ConsensusGate result |
| `logDissent` | Override decision | PersonaPassId, reason | DissentRecord |
| `composePersona` | User config | Base Persona[] | Composite Persona |

### File Structure Preview

```
src/features/persona/
  persona-engine.ts      # Persona loading and composition
  persona-pass.ts        # Execute a single perspective pass
  consensus.ts           # Multi-perspective evaluation
  dissent-logger.ts      # Minority opinion preservation
  built-in/              # Default personas (security, ux, architect, etc.)
  types.ts
  tokens.ts
  __tests__/
```

---

## Domain: Review Agents

Specialized review agents using the persona framework.

### Entities

| Entity | Key Fields | Description |
|--------|-----------|-------------|
| `ReviewAgent` | id, type (code/security/compliance/ux), persona, config | A configured review agent |
| `ReviewReport` | id, agentId, findings[], severity, verdict | Structured review output |
| `ReviewFinding` | id, severity (blocker/warning/suggestion), message, location, recommendation | Individual finding |
| `ReviewConfig` | projectId, enabledReviews[], severityOverrides | Per-project review settings |

### Relationships

- ReviewAgent uses a Persona (specialized reasoning lens)
- ReviewReport aggregates ReviewFindings
- ReviewConfig is per-project (different strictness levels)
- ReviewAgents run at spec gates and PR gates in workflows

### File Structure Preview

```
src/features/review-agents/
  review-runner.ts       # Orchestrate review passes
  agents/
    code-review.ts       # Style, patterns, complexity
    security-review.ts   # OWASP checks
    compliance-review.ts # License, regulatory
    ux-review.ts         # Accessibility, consistency
  report-builder.ts      # Structured report generation
  types.ts
  tokens.ts
  __tests__/
```

---

## Domain: Git Orchestrator

Multi-agent VCS coordination.

### Entities

| Entity | Key Fields | Description |
|--------|-----------|-------------|
| `Worktree` | id, path, branch, taskId, status | Isolated git worktree |
| `BranchPlan` | workflowId, branches[], mergeOrder | Branch strategy for a workflow |
| `ConflictAlert` | worktreeIds[], files[], severity | Predicted file conflict |
| `PullRequest` | id, branch, title, body, decisions[], testResults | Auto-generated PR |

### Relationships

- Worktree is created per agent task (1:1 with WorkflowNode when parallel)
- BranchPlan orchestrates merge order across worktrees
- ConflictAlert warns when worktrees will touch the same files
- PullRequest packages a worktree's changes for review

### File Structure Preview

```
src/features/git/
  worktree-manager.ts    # Create, track, cleanup worktrees
  branch-planner.ts      # Branch naming, merge order
  conflict-detector.ts   # Proactive overlap detection
  pr-generator.ts        # Auto PR creation with context
  types.ts
  tokens.ts
  __tests__/
```

---

## Domain: Account Manager

Multi-account usage tracking and cost attribution.

### Entities

| Entity | Key Fields | Description |
|--------|-----------|-------------|
| `Account` | id, name, type, apiKey, usageLimit | An API account profile |
| `UsageRecord` | id, accountId, sessionId, tokens, cost, model, timestamp | Per-call usage |
| `UsageSummary` | accountId, period, totalTokens, totalCost, byModel, byProject | Aggregated usage |
| `ReportCard` | period, projects[], decisions[], costs, patterns | Weekly retrospective |

### File Structure Preview

```
src/features/accounts/
  account-manager.ts     # Profile CRUD, assignment
  usage-tracker.ts       # Per-call recording
  usage-aggregator.ts    # Summaries, trends, alerts
  report-card.ts         # Weekly retrospective generation
  types.ts
  tokens.ts
  __tests__/
```

---

## Domain: Reliability

Production-grade failure prevention and recovery.

### Entities

| Entity | Key Fields | Description |
|--------|-----------|-------------|
| `CircuitBreaker` | id, type (turnCount/diffSize/confidence), threshold, state (closed/open/halfOpen) | Prevents runaway behavior |
| `RecoveryAction` | id, nodeId, type (retry/alternate/fallback/escalate), attempts, status | Error recovery step |
| `DeadLetterEntry` | id, nodeId, error, attempts, parkedAt | Persistently failing node |
| `HealthMetric` | type (contextDecay/confidence/errorRate), value, threshold, status | System health indicator |

### File Structure Preview

```
src/core/reliability/
  circuit-breaker.ts     # Turn count, diff size, confidence limits
  re-grounder.ts         # Force context re-read after errors
  recovery-manager.ts    # Retry, alternate, fallback, escalate
  dead-letter-queue.ts   # Park persistently failing tasks
  health-monitor.ts      # Context decay, confidence tracking
  types.ts
  tokens.ts
  __tests__/
```

---

## Domain: Integrations

External notifications and webhooks.

### Entities

| Entity | Key Fields | Description |
|--------|-----------|-------------|
| `NotificationChannel` | id, type (slack/discord/email), config, filters | A configured notification destination |
| `Notification` | id, channelId, event, message, sentAt, status | A sent notification |
| `Webhook` | id, direction (inbound/outbound), url, events[], secret | External event hook |

### File Structure Preview

```
src/features/integrations/
  notification-manager.ts # Channel routing, filtering, batching
  channels/
    slack.ts
    discord.ts
    email.ts
  webhook-manager.ts      # Inbound/outbound webhook handling
  types.ts
  tokens.ts
  __tests__/
```

---

## Domain: Plugin System

Extension architecture.

### Entities

| Entity | Key Fields | Description |
|--------|-----------|-------------|
| `Plugin` | id, name, version, manifest, status (installed/enabled/disabled), capabilities | An installed plugin |
| `PluginManifest` | name, version, capabilities[], dependencies[], mcpConfig | Plugin declaration |
| `ExtensionPoint` | type (tool/reviewAgent/workflowNode/persona/editFormat), registrationFn | Where plugins hook in |

### File Structure Preview

```
src/core/plugins/
  plugin-manager.ts      # Install, enable, disable, uninstall
  manifest-parser.ts     # Validate plugin.json
  sandbox.ts             # Isolated plugin execution
  extension-registry.ts  # Extension point registration
  types.ts
  tokens.ts
  __tests__/
```

---

## Domain: Project Onboarding

Auto-indexing and convention detection.

### Entities

| Entity | Key Fields | Description |
|--------|-----------|-------------|
| `ProjectProfile` | id, path, language, framework, conventions[], entryPoints[], testPatterns | Detected project characteristics |
| `Convention` | type (naming/structure/errorHandling/commits), pattern, confidence, source | A detected convention |
| `OnboardingReport` | projectId, detectedFeatures[], suggestedConfig, timestamp | Auto-generated project summary |

### File Structure Preview

```
src/features/onboarding/
  project-scanner.ts     # Auto-detect language, framework, structure
  convention-detector.ts # Infer naming, structure, patterns
  config-suggester.ts    # Suggest initial Claudius config
  report-generator.ts    # "Here's what I learned" summary
  types.ts
  tokens.ts
  __tests__/
```

---

## Domain: Research Engine

Deep research as workflow nodes.

### Entities

| Entity | Key Fields | Description |
|--------|-----------|-------------|
| `ResearchSession` | id, topic, phase (scout/dive/synthesize), status, sources[], findings[] | A research session |
| `ResearchSource` | id, sessionId, type (web/codebase/docs/memory/pdf), uri, title | A discovered source |
| `ResearchFinding` | id, sessionId, content, sourceIds[], confidence, tags | A distilled finding |
| `ResearchSynthesis` | id, sessionId, content, citations[], artifactPath | Final synthesized output |

### File Structure Preview

```
src/features/research/
  research-engine.ts     # Phase orchestration (scout/dive/synthesize)
  scout.ts               # Broad discovery across sources
  diver.ts               # Deep investigation of promising sources
  synthesizer.ts         # Distill findings into actionable output
  citation-tracker.ts    # Source attribution
  types.ts
  tokens.ts
  __tests__/
```

---

## Shared Types

Types that span multiple domains:

| Type | Used By | Description |
|------|---------|-------------|
| `SessionId` | Session, AgentLoop, Memory, Summarizer, Workspace, Accounts | Unique session identifier |
| `ProjectPath` | Session, Memory, Git, Onboarding, Accounts | Absolute path to a project root |
| `ModelConfig` | AgentLoop, Summarizer, Persona, ReviewAgents | Model provider + parameters |
| `Artifact` | Workflow, Research, ReviewAgents, SpecCompiler | Typed output that flows between nodes |
| `Status` | Session, Workflow, WorkflowNode, Worktree | Lifecycle status enum |
| `Severity` | ReviewAgents, Reliability, Integrations | blocker / warning / suggestion |
| `Badge` | Session, Workspace | needsInput / processing / idle / error / complete |

```
src/shared/
  types/
    ids.ts               # SessionId, WorkflowId, etc.
    status.ts            # Status, Badge, Severity enums
    model-config.ts      # ModelConfig type
    artifact.ts          # Artifact base type
  utils/
    debounce.ts
    retry.ts
    hash.ts
```

---

## Cascade Rules

What happens when parent entities are deleted or terminated:

| Parent | Children | On Delete |
|--------|----------|-----------|
| Session | AgentLoop, SessionState, Checkpoints, Summaries, UsageRecords, Tabs | Persist state to disk, remove from active workspace, retain history |
| Workflow | WorkflowNodes, Edges, Artifacts, DecisionLogs | Archive entire workflow with all artifacts and logs |
| WorkflowNode | ToolCalls, Artifacts, Gate, PersonaPasses | Cascade delete if workflow archived; retain artifacts if node retried |
| Worktree | Branch, local files | Git worktree remove, branch retained until PR merged or manually deleted |
| Account | UsageRecords | Reassign sessions to another account, retain usage history |
| Plugin | Registered tools, review agents, workflow node types | Unregister all extension points, notify affected workflows |
| Project (memory scope) | SemanticEntities, SemanticRelations, Conventions, ProjectProfile | Archive knowledge graph, remove from cross-project sharing |

---

## Event / Data Flow

Key events and who produces / consumes them:

| Event | Producer | Consumer(s) | Description |
|-------|----------|-------------|-------------|
| `session:stateChanged` | Session Manager | Persistence, Workspace (badge update) | Session state modified |
| `session:checkpointReached` | Session Manager | Summarizer, Memory (episodic store) | Checkpoint trigger |
| `turn:completed` | Agent Loop | Session Manager, Usage Tracker, Reliability (circuit breaker check) | A turn finished |
| `tool:invoked` | Agent Loop | Observability, Usage Tracker | Tool call executed |
| `workflow:gateReached` | Workflow Engine | Workspace (badge), Integrations (notification) | Gate needs attention |
| `workflow:nodeCompleted` | Workflow Engine | Dependency Resolver, Artifact Manager | Node finished, artifacts available |
| `workflow:nodeFailed` | Workflow Engine | Reliability (recovery), Dead Letter Queue | Node execution failed |
| `memory:entityExtracted` | Memory System | Knowledge Graph | New entity or relation discovered |
| `memory:contradictionDetected` | Memory System | User notification, Observability | Conflicting knowledge found |
| `git:conflictPredicted` | Git Orchestrator | Workflow Engine (serialize nodes), User notification | Overlap detected |
| `review:blockerFound` | Review Agent | Workflow Engine (halt gate), Integrations (notification) | Blocker-severity finding |
| `account:thresholdReached` | Usage Tracker | Workspace (alert), Integrations (notification) | Usage approaching limit |
| `reliability:circuitOpen` | Circuit Breaker | Agent Loop (terminate), Workflow Engine (escalate) | Runaway behavior detected |

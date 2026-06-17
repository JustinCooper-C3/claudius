# ADR-004: Graph-Based DAG Workflow Orchestration

**Status:** Accepted
**Date:** 2026-03-06

## Context

Coding agents need to coordinate multi-step tasks: spec-driven development phases, multi-file refactors, review pipelines, parallel agent dispatch. The orchestration primitive must support sequential steps, conditional branching, parallel execution, human gates, and pause/resume.

LangGraph (36.8M monthly PyPI downloads), Mastra, and Pydantic AI all converge on graph-based state machines as the winning pattern for agent orchestration.

## Decision

Claudius uses a **graph-based DAG (Directed Acyclic Graph) workflow engine** where:

- `WorkflowNode` represents a unit of work (agent task, gate check, artifact transform)
- `WorkflowEdge` connects nodes with optional `EdgeCondition` for branching
- `GateType` controls node transitions: `Auto` (log and proceed), `Review` (pause + notify), `Manual` (assign + block)
- `WorkflowTemplate` enables reusable workflow patterns (spec phases, review pipelines)
- Pause preserves state. Resume accepts modified plans. Rewind rolls back to any node.

Each node can spawn its own `AgentLoop` instance, enabling per-node model selection and persona configuration.

## Consequences

**Positive:**
- Natural fit for spec-driven development: spec phases map to nodes, dependencies to edges
- Gates provide graduated human oversight without blocking the entire workflow
- Templates enable workflow reuse (the "spec-new -> design -> tasks" pipeline is a template)
- Same primitive works for single-agent and multi-agent execution
- `DecisionLogEntry` provides audit trail for every gate decision

**Negative:**
- DAG constraint means no cyclic workflows (retry loops must be modeled as rewind operations)
- Graph execution engine is non-trivial to implement correctly (topological ordering, concurrent node scheduling)
- Pause/resume requires durable state serialization

**Mitigations:**
- Rewind-to-node covers the retry use case without introducing cycles
- `Workflow` struct with `WorkflowId` ties into `SessionManager` for durable persistence
- Artifact passing between nodes is typed (`ArtifactType` enum) preventing mismatched handoffs

## References

- Research synthesis, G2: "Graph-based state machines are the winning orchestration primitive"
- Research synthesis, Phase 1: "Graph-based workflow state machine" as foundation component
- Trait definitions: `src-tauri/src/core/workflow/traits.rs`

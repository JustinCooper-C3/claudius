# ADR-003: Three-Tier Memory Architecture

**Status:** Accepted
**Date:** 2026-03-06

## Context

Every existing coding agent treats the context window as primary memory, using compaction as a band-aid when it fills up. This has a hard ceiling: context decay is universal, compaction is lossy, and the "lost in the middle" problem means even large windows degrade. Claude Code's auto-memory is limited to the first 200 lines of MEMORY.md with no semantic retrieval. Mem0 (48.9k stars) provides a general memory layer but is not code-aware.

No production system has fully implemented a three-tier memory architecture, despite multiple academic and practitioner sources converging on it as the correct model.

## Decision

Claudius implements a **three-tier memory architecture** modeled after CPU cache hierarchies:

1. **Working Memory** (`WorkingMemoryStore`) -- Session-scoped, fast, in-memory. Current conversation context with health monitoring and compaction. Promotes entries to episodic when compacting.
2. **Episodic Memory** (`EpisodicMemoryStore`) -- Timestamped entries with similarity search. Records what happened, when, with confidence scores and contradiction detection on write.
3. **Semantic Memory** (`SemanticMemoryStore`) -- Entities and relations (knowledge graph). AST entities, dependency relationships, project patterns. Structural queries alongside vector search.

`MemoryRouter` provides cross-tier query with ranked, deduplicated results.

## Consequences

**Positive:**
- Information persists across sessions and degrades gracefully (working -> episodic -> semantic)
- Contradiction detection prevents memory poisoning
- Confidence scoring enables trust calibration
- Code-aware semantic memory (AST entities, dependency graphs) is a primary differentiator -- no competitor has this

**Negative:**
- Significant implementation complexity across three storage backends
- Embedding model dependency for similarity search
- Memory extraction pipeline requires LLM calls (cost)
- Risk of stale or incorrect entries accumulating over time

**Mitigations:**
- Each tier is an independent trait -- can be implemented incrementally
- `MemoryHealth` metrics expose staleness and contradiction counts for monitoring
- `SharingConfig` with opt-in categories gives users control over what persists

## References

- Research synthesis, Gap 1: "Memory-Native Coding Agent" -- primary differentiator
- Research synthesis, Pattern B: "Context Is the Scarce Resource, Not Compute"
- Research synthesis, G4: "Context window as substitute for memory" listed as hype
- Trait definitions: `src-tauri/src/core/memory/`

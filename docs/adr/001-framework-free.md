# ADR-001: Framework-Free Architecture

**Status:** Accepted
**Date:** 2026-03-06

## Context

Building a coding agent requires orchestration, tool dispatch, memory, and protocol handling. Frameworks like Mastra (21.8k stars), LangGraph (36.8M monthly PyPI downloads), and Pydantic AI offer these out of the box. The question: should Claudius build on a framework or go framework-free?

## Decision

Claudius adopts a **framework-free architecture**, extracting patterns from existing frameworks (graph-based state machines from LangGraph, suspend/resume from Mastra, DI from Pydantic AI) without taking runtime dependencies on any of them.

The core is pure Rust traits with zero third-party framework coupling. Patterns are borrowed; dependencies are not.

## Consequences

**Positive:**
- Maximum architectural control -- no framework roadmap dependency
- No risk of community fragmentation (see AutoGen's split into AG2 and AutoGen 0.4, which fractured its ecosystem)
- Trait-based boundaries allow swapping any subsystem without framework migration
- Claudius-specific optimizations (code-aware memory, spec-driven workflows) are not constrained by general-purpose abstractions

**Negative:**
- More upfront implementation work for orchestration primitives
- No ecosystem of pre-built framework integrations
- Must maintain our own workflow engine, DI wiring, and protocol adapters

**Mitigations:**
- The TAOR agent loop is ~50 lines of core logic -- not a significant implementation burden
- MCP compliance provides the integration ecosystem that frameworks otherwise offer
- Goose (32.5k stars, Rust/TS) validates the framework-free approach in practice

## References

- Research synthesis, G2: "AutoGen's fragmentation is a cautionary tale against framework coupling"
- Research synthesis, Pattern A: "The Agent Loop Is Solved; Everything Around It Is Not"
- Research synthesis, Cross-Cutting Pattern C: MCP provides integration without framework coupling
- `specs/20260306-architecture-goals/design.md` -- Technical Approach, principle 1

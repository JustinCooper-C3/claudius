# ADR-005: Trait-Based Dependency Injection, No Container

**Status:** Accepted
**Date:** 2026-03-06

## Context

Testability demands dependency injection -- every subsystem must accept its collaborators as parameters, not create them internally. The two common DI approaches are:

1. **Container-based** -- A runtime container resolves dependencies by token (TypeDI, InversifyJS, Spring). Requires registration, token management, and runtime resolution.
2. **Trait-based** -- Dependencies are trait bounds on constructor parameters. The compiler enforces wiring. No container, no tokens, no runtime resolution.

## Decision

Claudius uses **trait-based DI with constructor injection**. Dependencies are expressed as `Arc<dyn Trait + Send + Sync>` parameters. The composition root in `app.rs` (future) wires concrete implementations to trait bounds at application startup.

No `tokens.ts`, no `container.ts`, no DI framework.

## Consequences

**Positive:**
- Compiler enforces dependency contracts -- missing dependencies are compile errors, not runtime panics
- Zero runtime overhead -- no container lookups, no token resolution
- Idiomatic Rust -- this is how the ecosystem does DI (`Arc<dyn Trait>` is the standard pattern)
- Test isolation is trivial: pass mock implementations of any trait
- No framework dependency for DI infrastructure

**Negative:**
- Composition root can become large as subsystem count grows
- Adding a dependency requires threading it through constructors (no "just register and resolve")
- No automatic lifecycle management (singletons, scoped instances) -- must be managed manually

**Mitigations:**
- Composition root complexity is bounded by subsystem count (currently 12 core traits), not by feature count
- Explicit constructor parameters make dependency graphs visible and auditable
- `Arc` provides singleton semantics naturally -- same instance shared across consumers

## References

- Research synthesis, G2: "Dependency injection enables test isolation"
- Research synthesis, G2: "Pydantic AI's DI system" studied for patterns
- `CLAUDE.md` standards: "Trait-based DI (no container) -- Rust idiom"
- All trait files in `src-tauri/src/core/` follow this pattern

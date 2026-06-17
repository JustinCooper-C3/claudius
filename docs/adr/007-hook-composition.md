# ADR-007: Individual Hook Traits via HookRegistry

**Status:** Accepted
**Date:** 2026-03-06

## Context

The agent loop has three extension points where cross-cutting concerns inject behavior: before thinking (context assembly, persona injection), after acting (circuit breakers, observability), and after observing (memory extraction, summarization). The question is how to model these extension points.

Alternatives considered:
1. **Middleware chain** -- A single ordered pipeline where each middleware wraps the next. Common in web frameworks.
2. **Single hook trait** -- One trait with all hook methods, default no-op implementations.
3. **Individual hook traits** -- Separate traits per extension point, composed via a registry.

## Decision

Claudius uses **individual hook traits** (`PreThinkHook`, `PostActHook`, `PostObserveHook`) composed through a `HookRegistry`:

- Each hook is a single-method trait with a `name()` identifier
- `PreThinkHook::pre_think()` mutates messages and config (persona injection, context assembly)
- `PostActHook::post_act()` returns `HookAction` (continue / terminate / skip)
- `PostObserveHook::post_observe()` for memory extraction, summarization
- `HookRegistry` holds `Vec<Arc<dyn XxxHook>>` per hook type with ordered execution methods

## Consequences

**Positive:**
- Each hook implementation is tiny and single-purpose -- easy to test in isolation
- Hooks are independently registerable: a plugin can add a `PostActHook` without implementing the other hook types
- No ceremony: implement one trait method plus `name()`, register, done
- `HookAction` return type on `PostActHook` gives hooks control over loop flow without knowing about each other
- Hook errors are typed (`HookError`) and propagate through `AgentLoopError::HookFailed`

**Negative:**
- Three traits instead of one -- slightly more surface area to discover
- Hook ordering depends on registration order in `HookRegistry` (not priority-based)
- No built-in hook dependency resolution (hook A must run before hook B)

**Mitigations:**
- Registration order is explicit and auditable in the composition root
- Hook dependency is rare in practice -- most hooks are independent cross-cutting concerns
- If ordering becomes critical, `HookRegistry` can be extended with priority without breaking existing hooks

## References

- Key decision (MEMORY.md): "Individual hook traits + HookRegistry (not middleware chain)"
- `src-tauri/src/core/hooks.rs` -- all three hook traits, `HookAction`, `HookRegistry`
- Design doc: principle 6 -- "Hooks for cross-cutting concerns"

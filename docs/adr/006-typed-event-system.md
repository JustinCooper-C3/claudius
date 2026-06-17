# ADR-006: Typed SystemEvent Enum with Dual-Channel Bus

**Status:** Accepted
**Date:** 2026-03-06

## Context

Subsystems need to communicate without direct coupling. The session manager needs to know about memory events. The observability layer needs to see agent loop events. The UI needs workflow progress updates.

Common approaches: dynamic event bus (string-keyed, no compile-time safety), observer pattern (tight coupling), or typed event enums.

## Decision

Claudius uses a **typed `SystemEvent` enum** dispatched over **dual channels**:

- `SystemEvent` is a nested enum with sub-enums per domain: `SessionEvent`, `WorkflowEvent`, `MemoryEvent`, `AgentLoopEvent`, `McpEvent`, `PluginEvent`, `ReliabilityEvent`, `AccountEvent`
- **Critical channel** (Tokio `mpsc`): guaranteed delivery for events that must not be lost (state changes, errors, lifecycle transitions)
- **Informational channel** (Tokio `broadcast`): fire-and-forget for progress updates, metrics, UI notifications

`create_event_bus()` returns sender/receiver pairs for both channels.

## Consequences

**Positive:**
- Exhaustive `match` on `SystemEvent` catches missing handlers at compile time -- adding a new event variant forces all consumers to handle it
- Dual channels separate reliability guarantees: critical events never dropped, informational events are best-effort
- All events are `Clone` (required by broadcast), enabling multiple consumers
- No string-keyed event names, no typo bugs, no missing handler silent failures
- Event naming convention (`claudius:<domain>:<action>`) bridges to Tauri frontend events

**Negative:**
- Adding a new event variant requires updating all match sites (intentional but verbose)
- Broadcast channel can lag if consumers are slow (bounded buffer)
- All subsystems share the same event enum -- tight type coupling

**Mitigations:**
- Sub-enum nesting (`SystemEvent::Session(SessionEvent::StateChanged)`) keeps match arms organized
- Broadcast lag is acceptable for informational events by design
- Type coupling is the point -- it ensures compile-time completeness checking

## References

- Key decision (MEMORY.md): "Typed SystemEvent enum over broadcast channel (not dynamic bus)"
- `src-tauri/src/core/events.rs` -- full enum definition with all sub-events
- `src-tauri/src/core/mod.rs` -- async boundary and cancellation documentation

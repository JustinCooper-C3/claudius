# ADR-009: Web Portability as Architectural Constraint

**Status:** Accepted
**Date:** 2026-03-07

## Context

Claudius is built as a Tauri v2 desktop application. The question arose: what would it take to serve the UI as a web application accessible from a browser? Analysis revealed the architecture is already ~70% web-ready due to early decisions (framework-free core, typed IPC wrappers). This ADR formalizes web portability as a guiding constraint — not a deliverable, but a property we preserve.

## Decision

Claudius treats **web portability as a keep-alive architectural constraint**. We do not commit to shipping a web version on any timeline, but we actively prevent decisions that would make it hard.

The constraint is maintained through three invariants:

### 1. claudius-core stays Tauri-free

The `crates/claudius-core/` crate must never depend on Tauri. All traits, types, errors, and business logic live here. This is the portability load-bearing wall — an Axum server or any other backend can call the same code.

**Enforcement:** `! grep -rn "tauri" crates/claudius-core/Cargo.toml`

### 2. IPC wrappers remain a thin transport layer

Frontend code in `src/ipc/` must be a dumb translation layer: extract args, call backend, return typed result. No business logic, no Tauri-specific event patterns beyond what the wrapper abstracts. This ensures a web build can swap `invoke()` for `fetch()` mechanically.

**Litmus test:** Could you replace the body of every IPC function with a `fetch()` call in under an hour? If not, the wrapper is too thick.

### 3. Tauri plugins stay at the edges

Platform capabilities (filesystem, shell, clipboard, dialog) accessed via Tauri plugins must not be deeply coupled into core flows. Where possible, abstract behind traits so web equivalents can be swapped in.

## Web Migration Path (Reference)

When/if we pursue a web target, the work breaks down as:

| Layer | Change | Effort |
|-------|--------|--------|
| Backend | Axum/Actix server calling claudius-core | Medium |
| Frontend IPC | Swap invoke() wrappers to fetch() | Low |
| Type generation | specta supports OpenAPI/ts-rs | Low |
| Authentication | Add auth, sessions, CORS | Medium-High |
| File system access | Upload/download APIs replacing fs plugin | Medium |
| Terminal | WebSocket-backed PTY (tokio + portable-pty) | Medium |
| Tauri plugins | Web equivalents or feature-flag out | Low-Medium |

The recommended architecture at that point:

```
claudius-core (unchanged)
    |-- src-tauri/   (Tauri commands -> core)   <- desktop
    |-- src-server/  (Axum handlers -> core)    <- web

src/ipc/
    |-- tauri.ts    (invoke-based)
    |-- web.ts      (fetch-based)
    |-- index.ts    (re-exports based on build target)
```

## Consequences

**Positive:**
- Every architectural decision is evaluated against portability — prevents lock-in drift
- claudius-core remains testable without Tauri (already proven: 21 tests run without Tauri)
- Keeps the door open for web, mobile (via Tauri mobile), or headless server deployments
- Forces clean separation of concerns

**Negative:**
- Occasional extra abstraction where a direct Tauri API call would be simpler
- Cannot freely adopt every Tauri-specific convenience feature
- Developers must understand and respect the constraint

**Neutral:**
- No immediate deliverable — this is a constraint, not a feature
- The 70% number will stay roughly stable as long as the invariants hold

# Standards & Conventions -- Design Document

## Overview

This document defines the technical design for Claudius's coding standards, project structure, and development patterns. It translates the 12 user stories from the requirements into concrete conventions, file layouts, code patterns, and enforcement mechanisms. This is the blueprint that every future spec and implementation task references.

**Key constraint:** No source code exists yet. This spec produces documentation artifacts and configuration files -- not implementations. The Runnable Skeleton (Feature #4) creates the actual files; this spec defines what they must look like.

---

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Requirements | `specs/20260306-standards-conventions/requirements.md` | Source requirements (US-001 through US-012) |
| Product Vision | `CLAUDIUS.md` | Feature areas that define core vs features boundary |
| Foundation Roadmap | `docs/roadmaps/claudius-foundation/roadmap.md` | Tech stack decisions, dependency chain |
| Domain Analysis | `docs/roadmaps/claudius-foundation/domain-analysis.md` | Entity definitions, module relationships |
| Research Synthesis | `docs/research/20260306-ai-coding-landscape/02-synthesis.md` | Architecture patterns, DI patterns, TAOR loop |
| Agent Loop Research | `docs/research/20260306-ai-coding-landscape/02-research/agent-loop-architecture.md` | Claude Code internals, three-layer architecture |
| Frameworks Research | `docs/research/20260306-ai-coding-landscape/02-research/frameworks-and-protocols.md` | MCP protocol, graph-based orchestration patterns |
| Project Instructions | `CLAUDE.md` | Inherited standards: commits, boundaries, naming, testing |

---

## 1. Technical Approach

Each standard/convention is delivered as one of three artifact types:

| Artifact Type | Purpose | Enforcement |
|---------------|---------|-------------|
| **Documentation** | Human/agent-readable conventions in `docs/standards.md` and `CLAUDE.md` | Spec review, PR review |
| **Configuration** | Tool configs that enforce conventions at build time | `cargo clippy`, `biome`, `tsconfig.json` strict mode |
| **Code templates** | Reference patterns in `docs/patterns/` that agents copy-paste | Spec review, agent instructions |

The standards doc (`docs/standards.md`) is the single source of truth. `CLAUDE.md` gets a condensed version with pointers. Enforcement is layered: compiler first, linter second, review third.

---

## 2. Directory Layout

### Complete Project Structure

```
claudius/
  # Root configs
  Cargo.toml                        # Rust workspace root (single crate initially)
  package.json                      # Frontend deps (Vue, xterm.js, vitest)
  bun.lock                          # Bun lockfile
  vite.config.ts                    # Vite config for Tauri frontend
  vitest.config.ts                  # Frontend test config
  tsconfig.json                     # TypeScript config (strict mode)
  biome.json                        # Frontend linting/formatting
  claudius.toml                     # Project-level Claudius config

  # Documentation
  CLAUDE.md                         # Agent instructions (inherited + Claudius-specific)
  CLAUDIUS.md                       # Product vision
  docs/
    standards.md                    # Full coding standards document
    architecture.md                 # System architecture (Feature #3 output)
    patterns/                       # Reference code patterns
      rust-error.rs                 # Error type template
      rust-trait.rs                 # Trait + impl template
      vue-component.vue             # Component template
      vue-composable.ts             # Composable template
      vue-store.ts                  # Pinia store template
      ipc-command.rs                # Tauri command template
      ipc-wrapper.ts                # Frontend IPC wrapper template
    adr/                            # Architecture Decision Records
    roadmaps/                       # Feature roadmaps
    research/                       # Research projects

  # Rust backend
  src-tauri/
    Cargo.toml                      # Crate manifest (tauri, tokio, rusqlite, etc.)
    tauri.conf.json                 # Tauri app config (JSON, Tauri-managed)
    build.rs                        # Build script (specta type generation)
    clippy.toml                     # Clippy configuration
    src/
      main.rs                       # Tauri app entry, plugin registration
      lib.rs                        # Crate root, module tree declaration
      app.rs                        # Composition root -- wires all DI

      core/                         # Domain boundaries, traits, types
        mod.rs                      # Barrel: pub use of core public API
        error.rs                    # Base error types, Result alias
        config/
          mod.rs                    # Barrel
          schema.rs                 # Config struct definitions
          loader.rs                 # TOML loading, layer merging, validation
        agent_loop/
          mod.rs                    # Barrel
          traits.rs                 # AgentLoop, ThinkResult, ActResult traits
        session/
          mod.rs                    # Barrel
          traits.rs                 # SessionManager, Session traits
        workflow/
          mod.rs                    # Barrel
          traits.rs                 # WorkflowEngine, WorkflowNode traits
        memory/
          mod.rs                    # Barrel
          traits.rs                 # MemoryStore, MemoryRetriever traits
        mcp/
          mod.rs                    # Barrel
          traits.rs                 # McpClient, McpServer traits
        persona/
          mod.rs                    # Barrel
          traits.rs                 # PersonaEngine, Persona traits
        model_router/
          mod.rs                    # Barrel
          traits.rs                 # ModelRouter, RoutingDecision traits
        observability/
          mod.rs                    # Barrel
          traits.rs                 # Tracer, MetricsCollector traits

      features/                     # Concrete implementations
        mod.rs                      # Barrel: pub use of feature public API
        # (empty until Feature #3+ specs add implementations)

      shared/                       # Utilities used by both core and features
        mod.rs                      # Barrel
        id.rs                       # Branded ID types (SessionId, NodeId, etc.)
        timestamp.rs                # Timestamp utilities

      commands/                     # Tauri command handlers (thin layer)
        mod.rs                      # Barrel + command registration function
        # Future: session.rs, workflow.rs, etc.

      events/                       # Tauri event definitions
        mod.rs                      # Barrel + event name constants

    tests/                          # Integration tests
      common/
        mod.rs                      # Shared test utilities, test app builder
      # Future: session_test.rs, workflow_test.rs, etc.

  # Vue frontend
  src/
    main.ts                         # App entry point
    App.vue                         # Root component

    components/                     # Shared/base components
      base/                         # Base components (BaseButton, BaseInput, etc.)
      layout/                       # Layout singletons (TheHeader, TheSidebar, etc.)

    composables/                    # Shared composables
      # Future: useSession.ts, useWorkflow.ts, etc.

    stores/                         # Pinia stores
      # Future: useSessionStore.ts, useWorkflowStore.ts, etc.

    views/                          # Route-level page components
      # Future: SessionView.vue, WorkflowView.vue, etc.

    types/                          # Shared TypeScript types
      index.ts                      # Barrel
      generated/                    # specta-generated types from Rust (DO NOT EDIT)
        index.ts                    # Auto-generated barrel

    ipc/                            # Tauri IPC wrappers
      index.ts                      # Barrel
      invoke.ts                     # Typed invoke helper
      events.ts                     # Typed event listener helpers
      errors.ts                     # IPC error types and mapping
      # Future: session.ts, workflow.ts (domain-specific IPC)

    utils/                          # Frontend utilities
      logger.ts                     # Frontend structured logger

    assets/                         # Static assets (CSS, images, fonts)
      styles/
        main.css                    # Global styles

    __tests__/                      # Global test utilities (if needed)
      setup.ts                      # Vitest global setup
```

### Key Layout Rules

1. **Rust modules use directory-with-`mod.rs`** for any module with more than one file. Single-file modules are fine for leaf concepts.
2. **Maximum nesting depth: 3 levels** from `src/` (e.g., `src/core/config/loader.rs`). Deeper nesting signals a design problem.
3. **Tests co-locate with source** -- Rust uses `#[cfg(test)] mod tests` in the same file; Vue uses `FooComponent.spec.ts` next to `FooComponent.vue`.
4. **`generated/` directories are machine-written** -- never hand-edit. Controlled by build scripts.
5. **`commands/` is separate from `core/`** -- Tauri commands are an application boundary, not domain logic.

---

## 3. Rust Module Boundaries

### Core vs Features vs Shared

```
                    ┌─────────────┐
                    │   commands/  │  Application boundary (Tauri)
                    │   main.rs    │  Can import: core, features, shared
                    │   app.rs     │
                    └──────┬──────┘
                           │ uses
              ┌────────────┼────────────┐
              v            v            v
        ┌──────────┐ ┌──────────┐ ┌──────────┐
        │   core/  │ │ features/│ │  shared/ │
        │          │ │          │ │          │
        │ Traits   │ │ Impls    │ │ Utilities│
        │ Types    │ │ Adapters │ │ Helpers  │
        │ Errors   │ │ Handlers │ │ ID types │
        └──────────┘ └────┬─────┘ └──────────┘
              ^            │            ^
              │  imports   │  imports   │
              └────────────┘────────────┘

        core/ CANNOT import from features/
        features/ CAN import from core/ and shared/
        shared/ CANNOT import from core/ or features/
```

> **Note:** The `shared/` module cannot import from `core/` or `features/`. Shared utilities that return errors must define their own lightweight error types or use `std::result::Result` directly. They do not use domain-specific error enums from core.

### What Lives Where

| Module | Contains | Examples |
|--------|----------|---------|
| `core/` | Trait definitions, domain types, error enums, config schema | `AgentLoop` trait, `SessionManager` trait, `AgentLoopError`, `ClaudiusConfig` |
| `features/` | Concrete implementations of core traits, integration adapters | `TokioAgentLoop`, `SqliteMemoryStore`, `AnthropicModelRouter` |
| `shared/` | Pure utilities with zero domain knowledge | `SessionId` newtype, timestamp formatting, string helpers |
| `commands/` | Tauri `#[command]` handlers -- thin wrappers that delegate to core/features | `start_session`, `run_workflow`, `get_config` |
| `events/` | Tauri event name constants and payload types | `CLAUDIUS_SESSION_UPDATED`, `CLAUDIUS_LOG_ENTRY` |

### Enforcement Mechanism

Rust's module visibility system enforces the boundary at compile time:

```rust
// src-tauri/src/lib.rs -- module tree declaration
// The module tree itself enforces import direction.
// core/ modules only `use` from std, external crates, and shared/.
// features/ modules can `use` from core/ and shared/.

pub mod core;
pub mod features;
pub mod shared;
pub mod commands;
pub mod events;
```

Within `core/`, no file may contain `use crate::features::`. This is enforced by:

1. **Code review / agent instructions** (primary) -- agents are instructed never to add such imports
2. **A CI grep check** (secondary) -- a script that fails if `core/` files import from `features/`
3. **Future: Cargo workspace split** -- when complexity warrants it, `core` becomes its own crate that literally cannot see `features`

```bash
# CI boundary check (run in src-tauri/)
# Fails if any file in core/ imports from features/
! grep -rn "use crate::features" src/core/
```

---

## 4. Rust Conventions Detail

### Module Structure

- **Module naming:** `snake_case` -- one module per domain concept (e.g., `agent_loop`, `model_router`)
- **File organization:** Use `mod.rs` for modules with multiple files. Use a single named file (`session.rs`) when the module is self-contained. Migrate to directory form when a second file is needed.
- **Barrel exports:** Every module's `mod.rs` re-exports its public API. Consumers import from the barrel, not from internal files.

```rust
// src-tauri/src/core/session/mod.rs -- barrel export example
mod traits;
mod types;

pub use traits::{Session, SessionManager};
pub use types::{SessionId, SessionState, SessionMetadata};
```

### Visibility Rules

| Visibility | When to Use |
|-----------|-------------|
| (private, no keyword) | Default. Everything starts private. |
| `pub(crate)` | Cross-module within the crate. Used for types that features/ needs but aren't part of the external API. |
| `pub` | Public API surface. Used in barrel exports, Tauri commands, and anything consumers of the crate would use. |
| `pub(super)` | Rarely. Only for helper functions shared between sibling submodules within the same parent. |

### Naming Conventions

| Kind | Convention | Example |
|------|-----------|---------|
| Types (struct, enum, trait) | `PascalCase` | `SessionManager`, `AgentLoopError` |
| Functions, methods | `snake_case` | `start_session`, `get_active_nodes` |
| Constants | `SCREAMING_SNAKE_CASE` | `MAX_TURNS`, `DEFAULT_MODEL` |
| Modules | `snake_case` | `agent_loop`, `model_router` |
| Type aliases | `PascalCase` | `Result<T>` (module-level alias) |
| Trait methods | `snake_case`, verb-first | `fn execute()`, `fn get_state()`, `fn is_active()` |

### Import Ordering

Imports are grouped with blank lines between groups, in this order:

```rust
// 1. Standard library
use std::collections::HashMap;
use std::sync::Arc;

// 2. External crates
use serde::{Deserialize, Serialize};
use thiserror::Error;
use tokio::sync::RwLock;

// 3. Crate-internal (other modules)
use crate::core::error::Result;
use crate::shared::id::SessionId;

// 4. Self module (submodules)
use super::types::SessionState;
```

### Struct and Enum Conventions

- All public structs derive `Debug` at minimum
- Structs crossing the IPC boundary derive `Serialize, Deserialize` (serde) and use `specta::Type` for TypeScript generation
- Enums that represent errors derive `thiserror::Error`
- Builder pattern for complex construction (more than 4 required fields)

---

## 5. Rust Error Handling

### Strategy

- **`thiserror`** for all domain error types -- typed, enum-based errors with `#[error("...")]` messages
- **`anyhow`** only at application boundaries: `main.rs`, CLI handlers, Tauri command error conversion
- Each module defines its own error enum and `Result<T>` alias
- Error names are predictable: module `mcp` produces `McpError`, module `session` produces `SessionError`

### Error Type Hierarchy

```rust
// src-tauri/src/core/error.rs -- base error infrastructure

use thiserror::Error;

/// Top-level error type for the Claudius application.
/// Used at application boundaries (main.rs, Tauri commands).
/// Feature modules define their own specific error enums.
#[derive(Debug, Error)]
pub enum ClaudiusError {
    #[error("agent loop error: {0}")]
    AgentLoop(#[from] crate::core::agent_loop::AgentLoopError),

    #[error("session error: {0}")]
    Session(#[from] crate::core::session::SessionError),

    #[error("config error: {0}")]
    Config(#[from] crate::core::config::ConfigError),

    #[error("mcp error: {0}")]
    Mcp(#[from] crate::core::mcp::McpError),

    #[error("memory error: {0}")]
    Memory(#[from] crate::core::memory::MemoryError),

    #[error("workflow error: {0}")]
    Workflow(#[from] crate::core::workflow::WorkflowError),

    #[error("unexpected error: {0}")]
    Unexpected(#[from] anyhow::Error),
}

/// Convenience alias for the top-level error type.
pub type Result<T> = std::result::Result<T, ClaudiusError>;
```

### Per-Module Error Pattern

```rust
// src-tauri/src/core/session/error.rs -- per-module error example

use thiserror::Error;

#[derive(Debug, Error)]
pub enum SessionError {
    #[error("session not found: {id}")]
    NotFound { id: String },

    #[error("session already exists: {id}")]
    AlreadyExists { id: String },

    #[error("invalid session state transition from {from:?} to {to:?}")]
    InvalidStateTransition {
        from: SessionState,
        to: SessionState,
    },

    #[error("storage error: {0}")]
    Storage(#[from] rusqlite::Error),
}

/// Module-level Result alias.
pub type Result<T> = std::result::Result<T, SessionError>;
```

### Error Conversion Rules

| Scenario | Pattern |
|----------|---------|
| Child error into parent | Use `#[from]` for automatic conversion (e.g., `SessionError` into `ClaudiusError`) |
| External crate error into domain error | Use `#[from]` if 1:1 mapping, otherwise use `.map_err()` with explicit context |
| Adding context to an error | Use `anyhow::Context` at application boundaries only; within domain code, create a specific variant |
| Crossing IPC boundary | Serialize to a structured JSON error response (see section 7) |

### Tauri Command Error Serialization

```rust
// Tauri commands return a serializable error response, not raw Rust errors.

use serde::Serialize;
use specta::Type;

#[derive(Debug, Serialize, Type)]
pub struct CommandError {
    /// Machine-readable error code (e.g., "SESSION_NOT_FOUND")
    pub code: String,
    /// Human-readable message (safe for display)
    pub message: String,
    /// Optional additional details (omitted for sensitive errors)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<serde_json::Value>,
}

// Conversion from domain errors to command errors:
impl From<ClaudiusError> for CommandError {
    fn from(err: ClaudiusError) -> Self {
        match &err {
            ClaudiusError::Session(SessionError::NotFound { id }) => CommandError {
                code: "SESSION_NOT_FOUND".into(),
                message: format!("Session '{}' not found", id),
                details: None,
            },
            // ... other mappings
            ClaudiusError::Unexpected(_) => CommandError {
                code: "INTERNAL_ERROR".into(),
                message: "An unexpected error occurred".into(),
                details: None, // Redact internals
            },
        }
    }
}
```

---

## 6. Vue/TypeScript Conventions Detail

### Component Patterns

**File naming:** PascalCase, multi-word names required.

| Prefix | Usage | Example |
|--------|-------|---------|
| `Base` | Reusable base components (buttons, inputs) | `BaseButton.vue`, `BaseInput.vue` |
| `The` | Singleton layout components | `TheHeader.vue`, `TheSidebar.vue` |
| (none) | Feature components, named by domain | `SessionPanel.vue`, `WorkflowGraph.vue` |

**Component template:**

```vue
<!-- All components MUST use script setup + TypeScript -->
<script setup lang="ts">
// 1. Vue imports
import { ref, computed, onMounted } from 'vue'

// 2. External library imports
import { useVModel } from '@vueuse/core'

// 3. Internal imports (components, composables, stores, types)
import BaseButton from '@/components/base/BaseButton.vue'
import { useSession } from '@/composables/useSession'
import type { Session } from '@/types'

// 4. Props and emits
interface Props {
  sessionId: string
  compact?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  compact: false,
})

const emit = defineEmits<{
  close: [sessionId: string]
}>()

// 5. Composables
const { session, isLoading } = useSession(props.sessionId)

// 6. Reactive state
const isExpanded = ref(false)

// 7. Computed
const displayName = computed(() => session.value?.name ?? 'Untitled')

// 8. Methods
function handleClose() {
  emit('close', props.sessionId)
}

// 9. Lifecycle
onMounted(() => {
  // ...
})
</script>

<template>
  <!-- Template goes here -->
</template>

<style scoped>
/* Scoped styles -- always scoped unless there's a documented reason */
</style>
```

### Composable Pattern

```typescript
// src/composables/useSession.ts
import { ref, computed, onUnmounted, type Ref } from 'vue'
import { invokeGetSession, invokeStartSession } from '@/ipc/session'
import type { Session } from '@/types'

/**
 * Composable for managing a single session's state.
 *
 * @param sessionId - The session to manage
 * @returns Reactive session state and operations
 */
export function useSession(sessionId: string) {
  const session = ref<Session | null>(null)
  const isLoading = ref(false)
  const error = ref<Error | null>(null)

  async function load() {
    isLoading.value = true
    try {
      session.value = await invokeGetSession(sessionId)
    } catch (e) {
      error.value = e instanceof Error ? e : new Error(String(e))
    } finally {
      isLoading.value = false
    }
  }

  const isActive = computed(() => session.value?.state === 'active')

  // Cleanup on unmount
  onUnmounted(() => {
    // Cancel subscriptions, etc.
  })

  // Always return a typed object (not a tuple)
  return {
    session,
    isLoading,
    error,
    isActive,
    load,
  }
}
```

**Composable rules:**
- Prefix: `use{Name}`
- Return a named object (not a tuple/array -- agents need to see the shape)
- Shared composables live in `src/composables/`
- Feature-specific composables co-locate with the feature
- Always type the return explicitly or let inference handle it (no `any`)

### Pinia Store Pattern

```typescript
// src/stores/useSessionStore.ts
import { ref, computed } from 'vue'
import { defineStore } from 'pinia'
import { invokeListSessions } from '@/ipc/session'
import type { Session } from '@/types'

export const useSessionStore = defineStore('session', () => {
  // State
  const sessions = ref<Map<string, Session>>(new Map())
  const activeSessionId = ref<string | null>(null)

  // Getters
  const activeSession = computed(() =>
    activeSessionId.value ? sessions.value.get(activeSessionId.value) ?? null : null
  )
  const sessionCount = computed(() => sessions.value.size)

  // Actions
  async function loadSessions() {
    const list = await invokeListSessions()
    sessions.value = new Map(list.map(s => [s.id, s]))
  }

  function setActive(id: string) {
    activeSessionId.value = id
  }

  return {
    sessions,
    activeSessionId,
    activeSession,
    sessionCount,
    loadSessions,
    setActive,
  }
})
```

**Store rules:**
- One store per domain (`useSessionStore`, `useWorkflowStore`, `useConfigStore`)
- Always use setup syntax with `defineStore`
- Naming: `use{Domain}Store`
- Stores call IPC wrappers, never `invoke()` directly
- No business logic in stores -- stores are state containers, composables hold logic

### TypeScript Rules

- **Strict mode required** (`tsconfig.json` with `strict: true`)
- **`any` is prohibited** -- use `unknown` and narrow, or define a proper type. The only exception is explicit `// eslint-disable-next-line @typescript-eslint/no-explicit-any` with a justification comment.
- **`@claudius/*` namespace** for any future internal npm packages (frontend-only scope)
- **Path aliases:** `@/` maps to `src/` in both tsconfig and Vite

### Frontend Import Ordering

```typescript
// 1. Vue core
import { ref, computed } from 'vue'

// 2. External libraries
import { useVModel } from '@vueuse/core'
import { storeToRefs } from 'pinia'

// 3. Internal modules (components, composables, stores)
import BaseButton from '@/components/base/BaseButton.vue'
import { useSession } from '@/composables/useSession'
import { useSessionStore } from '@/stores/useSessionStore'

// 4. Types (always last, always `import type`)
import type { Session, SessionState } from '@/types'
```

---

## 7. Cross-Boundary Patterns (Rust <-> TypeScript)

### specta Integration

[specta](https://github.com/oscartbeaumont/specta) generates TypeScript types from Rust structs and Tauri command bindings. This eliminates IPC type drift.

**Build-time flow:**

```
Rust structs (serde + specta::Type)
        |
        v  (build.rs or tauri plugin)
TypeScript interfaces
        |
        v  (written to src/types/generated/)
Frontend imports from generated types
```

**Rust side -- annotate types for export:**

```rust
use serde::{Deserialize, Serialize};
use specta::Type;

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct Session {
    pub id: String,
    pub name: String,
    pub state: SessionState,
    pub created_at: String,  // ISO 8601
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub enum SessionState {
    Active,
    Idle,
    Processing,
    Error,
    Complete,
}
```

**Generated TypeScript (DO NOT EDIT):**

```typescript
// src/types/generated/index.ts -- auto-generated by specta
export interface Session {
  id: string
  name: string
  state: SessionState
  created_at: string
  updated_at: string
}

export type SessionState = 'Active' | 'Idle' | 'Processing' | 'Error' | 'Complete'
```

### Tauri Command Conventions

**Rust side -- command definition:**

```rust
// src-tauri/src/commands/session.rs

use tauri::State;
use crate::core::session::{SessionManager, Session};
use crate::commands::error::CommandError;

/// Tauri commands are thin handlers: extract input -> call service -> shape response.
/// No business logic lives here.
#[tauri::command]
#[specta::specta]
pub async fn get_session(
    id: String,
    session_mgr: State<'_, Arc<dyn SessionManager>>,
) -> Result<Session, CommandError> {
    session_mgr.get(&id).await.map_err(CommandError::from)
}

#[tauri::command]
#[specta::specta]
pub async fn start_session(
    name: String,
    session_mgr: State<'_, Arc<dyn SessionManager>>,
) -> Result<Session, CommandError> {
    session_mgr.create(&name).await.map_err(CommandError::from)
}
```

**Command naming:** `snake_case` in Rust (e.g., `get_session`), specta generates `camelCase` TypeScript bindings (e.g., `getSession`).

**Command registration:**

```rust
// src-tauri/src/commands/mod.rs
pub mod session;
pub mod error;

pub fn register_commands(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    builder.invoke_handler(tauri::generate_handler![
        session::get_session,
        session::start_session,
    ])
}
```

### Frontend IPC Wrappers

Every Tauri `invoke` call is wrapped in a typed function. The frontend never calls `invoke()` directly.

```typescript
// src/ipc/invoke.ts -- base typed invoke helper

import { invoke } from '@tauri-apps/api/core'
import { mapCommandError } from './errors'

/**
 * Typed invoke wrapper. All IPC calls go through this.
 * Catches Tauri error responses and maps them to typed errors.
 */
export async function typedInvoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args)
  } catch (error) {
    throw mapCommandError(error)
  }
}
```

```typescript
// src/ipc/session.ts -- domain-specific IPC

import { typedInvoke } from './invoke'
import type { Session } from '@/types/generated'

export async function invokeGetSession(id: string): Promise<Session> {
  return typedInvoke<Session>('get_session', { id })
}

export async function invokeStartSession(name: string): Promise<Session> {
  return typedInvoke<Session>('start_session', { name })
}
```

### Event Naming Convention

Tauri events use a namespaced format: `claudius:<domain>:<action>`

```rust
// src-tauri/src/events/mod.rs

/// Event name constants. All events follow the pattern: claudius:<domain>:<action>
pub const SESSION_UPDATED: &str = "claudius:session:updated";
pub const SESSION_ERROR: &str = "claudius:session:error";
pub const WORKFLOW_NODE_CHANGED: &str = "claudius:workflow:node-changed";
pub const LOG_ENTRY: &str = "claudius:log:entry";
```

```typescript
// src/ipc/events.ts -- typed event listener wrappers

import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import type { Session, LogEntry } from '@/types/generated'

export function onSessionUpdated(callback: (session: Session) => void): Promise<UnlistenFn> {
  return listen<Session>('claudius:session:updated', (event) => {
    callback(event.payload)
  })
}

export function onLogEntry(callback: (entry: LogEntry) => void): Promise<UnlistenFn> {
  return listen<LogEntry>('claudius:log:entry', (event) => {
    callback(event.payload)
  })
}
```

### IPC Error Mapping

```typescript
// src/ipc/errors.ts

export class ClaudiusIpcError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message)
    this.name = 'ClaudiusIpcError'
  }
}

export function mapCommandError(raw: unknown): ClaudiusIpcError {
  if (typeof raw === 'object' && raw !== null && 'code' in raw) {
    const err = raw as { code: string; message: string; details?: unknown }
    return new ClaudiusIpcError(err.code, err.message, err.details)
  }
  return new ClaudiusIpcError('UNKNOWN', String(raw))
}
```

---

## 8. Configuration Schema

### Layer Architecture

```
Session overrides (env vars, CLI flags)     -- highest priority
        |
User config (~/.config/claudius/config.toml)
        |
Project config (./claudius.toml)
        |
Compiled defaults                           -- lowest priority
```

Precedence: session > user > project > defaults.

### TOML Config Structure

```toml
# claudius.toml -- project-level config example

# Schema version for migration support
config_version = 1

[logging]
level = "info"                    # error | warn | info | debug | trace
format = "pretty"                 # pretty | json
# Span targets can override per-module
[logging.targets]
"claudius::core::agent_loop" = "debug"
"claudius::core::mcp" = "trace"

[models]
default = "claude-sonnet-4-20250514"
architect = "claude-opus-4-20250514"
fast = "claude-haiku-4-20250514"

[session]
auto_save_interval_secs = 30
max_turns = 200
compaction_threshold = 0.5        # Compact when context usage exceeds this ratio

[workflow]
max_parallel_nodes = 4
default_gate = "review"           # auto | review | manual
```

### Rust Config Types

```rust
// src-tauri/src/core/config/schema.rs

use serde::Deserialize;

#[derive(Debug, Deserialize)]
pub struct ClaudiusConfig {
    #[serde(default = "default_config_version")]
    pub config_version: u32,
    #[serde(default)]
    pub logging: LoggingConfig,
    #[serde(default)]
    pub models: ModelsConfig,
    #[serde(default)]
    pub session: SessionConfig,
    #[serde(default)]
    pub workflow: WorkflowConfig,
}

#[derive(Debug, Deserialize)]
pub struct LoggingConfig {
    #[serde(default = "default_log_level")]
    pub level: String,
    #[serde(default = "default_log_format")]
    pub format: String,
    #[serde(default)]
    pub targets: std::collections::HashMap<String, String>,
}

// ... other config structs follow the same pattern
// All fields have serde defaults so partial configs are valid
```

### Config Loading

```rust
// src-tauri/src/core/config/loader.rs -- pseudocode

pub fn load_config() -> Result<ClaudiusConfig, ConfigError> {
    // 1. Start with compiled defaults
    let mut config = ClaudiusConfig::default();

    // 2. Layer project config (./claudius.toml)
    if let Some(project_config) = load_toml("./claudius.toml")? {
        config.merge(project_config);
    }

    // 3. Layer user config (~/.config/claudius/config.toml)
    if let Some(user_config) = load_toml(user_config_path()?)? {
        config.merge(user_config);
    }

    // 4. Layer session overrides (env vars)
    config.apply_env_overrides();

    // 5. Validate
    config.validate()?;

    Ok(config)
}
```

### Config File Locations

| Layer | Location | Checked In? |
|-------|----------|-------------|
| Project | `./claudius.toml` | Yes |
| User | `~/.config/claudius/config.toml` (Linux/macOS) or `%APPDATA%/claudius/config.toml` (Windows) | No |
| Session | Environment variables (`CLAUDIUS_LOG_LEVEL`, etc.) and CLI flags | No |

### Sensitive Config Rules

- **Secrets never in project-level config.** API keys, tokens, and credentials go in user-level config or environment variables only.
- **Environment variable interpolation:** Config values can reference env vars with `${VAR_NAME}` syntax. The loader resolves these at load time.
- **`.gitignore`:** User-level config paths are never in the repo. The project config template documents which fields expect env var references for secrets.

### Schema Evolution

- `config_version` field tracks the schema version (integer, starts at 1)
- Config loader checks the version and runs migrations if needed
- Migrations are code functions: `fn migrate_v1_to_v2(old: Value) -> Value`
- Unknown fields are ignored (forward-compatible) -- serde's `#[serde(deny_unknown_fields)]` is NOT used on config types

---

## 9. Trait-Based Dependency Injection

### Pattern

Claudius uses Rust's trait system for DI. No container framework. The compiler enforces contracts.

```
          core/ defines TRAITS
                |
          features/ provides IMPLS
                |
          app.rs WIRES them together
                |
          commands/ receives them via Tauri State
```

### Trait Definition Convention

```rust
// src-tauri/src/core/session/traits.rs

use async_trait::async_trait;

/// Manages session lifecycle: create, get, update, delete.
/// Implementations may use SQLite, in-memory storage, etc.
#[async_trait]
pub trait SessionManager: Send + Sync {
    async fn create(&self, name: &str) -> Result<Session>;
    async fn get(&self, id: &str) -> Result<Session>;
    async fn list(&self) -> Result<Vec<Session>>;
    async fn update(&self, session: &Session) -> Result<()>;
    async fn delete(&self, id: &str) -> Result<()>;
}
```

**Rules:**
- Traits live in `core/` -- always
- All async traits use `#[async_trait]` (until Rust stabilizes async trait methods enough for our use cases)
- Traits that need to be shared across threads require `Send + Sync` bounds
- Trait objects use `Arc<dyn Trait>` for shared ownership across Tauri state

### Composition Root

```rust
// src-tauri/src/app.rs -- the one place where concrete types are constructed

use std::sync::Arc;
use crate::core::session::SessionManager;
use crate::features::sqlite_session::SqliteSessionManager;

pub struct AppState {
    pub session_manager: Arc<dyn SessionManager>,
    // pub workflow_engine: Arc<dyn WorkflowEngine>,
    // pub memory_store: Arc<dyn MemoryStore>,
    // ... all trait objects wired here
}

impl AppState {
    pub fn new(config: &ClaudiusConfig) -> Result<Self> {
        let session_manager = Arc::new(
            SqliteSessionManager::new(&config.database_path)?
        );

        Ok(Self { session_manager })
    }
}
```

```rust
// src-tauri/src/main.rs -- registers state with Tauri

fn main() {
    let config = load_config().expect("failed to load config");
    let state = AppState::new(&config).expect("failed to initialize app");

    tauri::Builder::default()
        .manage(state.session_manager.clone())
        // .manage(state.workflow_engine.clone())
        .invoke_handler(tauri::generate_handler![/* ... */])
        .run(tauri::generate_context!())
        .expect("failed to run tauri app");
}
```

### Test Double Convention

```rust
// In the test module of any file that needs a mock:
#[cfg(test)]
mod tests {
    use super::*;

    /// Test double for SessionManager.
    /// Returns canned responses for unit testing.
    struct MockSessionManager {
        sessions: Vec<Session>,
    }

    #[async_trait]
    impl SessionManager for MockSessionManager {
        async fn create(&self, name: &str) -> Result<Session> {
            Ok(Session { id: "test-1".into(), name: name.into(), /* ... */ })
        }
        async fn get(&self, id: &str) -> Result<Session> {
            self.sessions.iter()
                .find(|s| s.id == id)
                .cloned()
                .ok_or(SessionError::NotFound { id: id.into() }.into())
        }
        // ...
    }
}
```

For mocks needed across multiple test files, place them in a `testutil` module:

```rust
// src-tauri/src/core/session/testutil.rs
// Only compiled during tests
#[cfg(test)]
pub struct MockSessionManager { /* ... */ }
```

### Rationale: No DI Container

Rust's type system + traits provides compile-time DI verification. A runtime container would:
- Add runtime reflection overhead (unidiomatic in Rust)
- Lose compile-time type safety
- Add a dependency for something the language already solves
- Make errors runtime instead of compile-time

The composition root pattern (`app.rs`) is explicit, auditable, and grep-able.

---

## 10. Logging Architecture

### Rust Side: `tracing`

The `tracing` crate is the standard for all Rust-side logging. No `println!`, no `log` crate.

**Log levels and usage:**

| Level | Usage | Example |
|-------|-------|---------|
| `error` | User-impacting failures, unrecoverable errors | Session crash, DB corruption, IPC failure |
| `warn` | Recoverable issues, degraded behavior | Config fallback to defaults, retry succeeded |
| `info` | Significant state changes, request lifecycle | Session created, workflow started, command invoked |
| `debug` | Developer diagnostics, intermediate state | Config loaded from path X, cache hit/miss |
| `trace` | Fine-grained execution flow | Entering function, loop iteration, raw payloads |

**Structured fields required on all log entries:**

```rust
use tracing::{info, instrument, warn};

// Spans wrap public functions in core and all Tauri commands
#[instrument(skip(session_mgr), fields(session_id = %id))]
pub async fn get_session(
    id: String,
    session_mgr: State<'_, Arc<dyn SessionManager>>,
) -> Result<Session, CommandError> {
    info!("fetching session");
    let session = session_mgr.get(&id).await.map_err(|e| {
        warn!(error = %e, "session lookup failed");
        CommandError::from(e)
    })?;
    info!(state = ?session.state, "session retrieved");
    Ok(session)
}
```

**Span conventions -- when to create spans:**

- Every `pub` function in `core/`
- Every Tauri command
- Every tool invocation (MCP call)
- Every workflow node execution
- Every database operation

**Log format:**

| Environment | Format | Crate |
|-------------|--------|-------|
| Development | Pretty-printed, colorized, human-readable | `tracing-subscriber` with `fmt::format::Pretty` |
| Production / file output | JSON structured (one JSON object per line) | `tracing-subscriber` with `fmt::format::Json` |

**Subscriber setup:**

```rust
// src-tauri/src/main.rs (simplified)

use tracing_subscriber::{fmt, EnvFilter, prelude::*};

fn init_logging(config: &LoggingConfig) {
    let filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new(&config.level));

    match config.format.as_str() {
        "json" => {
            tracing_subscriber::registry()
                .with(filter)
                .with(fmt::layer().json())
                .init();
        }
        _ => {
            tracing_subscriber::registry()
                .with(filter)
                .with(fmt::layer().pretty())
                .init();
        }
    }
}
```

### Frontend Side: Unified Logging via Tauri Events

Frontend logs are forwarded to the Rust backend for a single unified log stream.

```typescript
// src/utils/logger.ts

import { emit } from '@tauri-apps/api/event'

export type LogLevel = 'error' | 'warn' | 'info' | 'debug' | 'trace'

interface LogEntry {
  level: LogLevel
  message: string
  module: string
  timestamp: string
  fields?: Record<string, unknown>
}

class Logger {
  constructor(private module: string) {}

  error(message: string, fields?: Record<string, unknown>) {
    this.log('error', message, fields)
  }

  warn(message: string, fields?: Record<string, unknown>) {
    this.log('warn', message, fields)
  }

  info(message: string, fields?: Record<string, unknown>) {
    this.log('info', message, fields)
  }

  debug(message: string, fields?: Record<string, unknown>) {
    this.log('debug', message, fields)
  }

  private log(level: LogLevel, message: string, fields?: Record<string, unknown>) {
    const entry: LogEntry = {
      level,
      message,
      module: this.module,
      timestamp: new Date().toISOString(),
      fields,
    }

    // Forward to backend via Tauri event
    emit('claudius:log:entry', entry)

    // Also log to browser console in dev
    if (import.meta.env.DEV) {
      const consoleFn = level === 'error' ? console.error
        : level === 'warn' ? console.warn
        : console.log
      consoleFn(`[${this.module}]`, message, fields ?? '')
    }
  }
}

/** Create a logger scoped to a module */
export function createLogger(module: string): Logger {
  return new Logger(module)
}
```

**Usage in components/composables:**

```typescript
const log = createLogger('composables:useSession')
log.info('loading session', { sessionId })
```

**Backend listener** receives `claudius:log:entry` events and feeds them into the `tracing` pipeline, so frontend and backend logs appear in the same stream.

### Observability Hooks (Extension Points)

```rust
// Defined in core/observability/traits.rs -- future extension point

/// Extension point for observability consumers.
/// Plugins can implement this to receive traces and metrics.
pub trait ObservabilitySubscriber: Send + Sync {
    fn on_span_start(&self, span: &SpanData);
    fn on_span_end(&self, span: &SpanData);
    fn on_event(&self, event: &EventData);
}
```

This is an interface definition only (Feature #3 will flesh it out). The key decision: observability is a first-class extension point, not an afterthought.

---

## 11. Testing Architecture

### Rust Testing

**Unit tests** -- co-located in the same file:

```rust
// src-tauri/src/core/session/traits.rs

// ... trait and type definitions above ...

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_session_state_default_is_idle() {
        let state = SessionState::default();
        assert_eq!(state, SessionState::Idle);
    }

    #[tokio::test]
    async fn test_create_session_returns_active_state() {
        let mgr = MockSessionManager::default();
        let session = mgr.create("test").await.unwrap();
        assert_eq!(session.state, SessionState::Active);
    }
}
```

**Test naming convention:** `test_<behavior>_when_<condition>` or `test_<behavior>_<expected_result>`

```rust
#[test]
fn test_config_merge_session_overrides_project() { /* ... */ }

#[test]
fn test_session_not_found_returns_error() { /* ... */ }

#[tokio::test]
async fn test_workflow_node_transitions_to_complete_when_gate_passes() { /* ... */ }
```

**Integration tests** -- in `src-tauri/tests/`:

```rust
// src-tauri/tests/common/mod.rs

use claudius::app::AppState;
use claudius::core::config::ClaudiusConfig;

/// Build a test app state with in-memory implementations.
pub fn test_app_state() -> AppState {
    let config = ClaudiusConfig::test_defaults();
    AppState::new(&config).expect("test app state init failed")
}
```

```rust
// src-tauri/tests/session_test.rs

mod common;

#[tokio::test]
async fn test_session_create_and_retrieve() {
    let state = common::test_app_state();
    let session = state.session_manager.create("integration-test").await.unwrap();
    let retrieved = state.session_manager.get(&session.id).await.unwrap();
    assert_eq!(session.id, retrieved.id);
}
```

### Vue/TypeScript Testing

**Framework:** Vitest, co-located with source.

**File naming:** `{ComponentName}.spec.ts` next to the component.

```
src/
  components/
    SessionPanel.vue
    SessionPanel.spec.ts      # Tests live right here
  composables/
    useSession.ts
    useSession.spec.ts
  stores/
    useSessionStore.ts
    useSessionStore.spec.ts
```

**Test pattern:**

```typescript
// src/components/SessionPanel.spec.ts

import { describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createTestingPinia } from '@pinia/testing'
import SessionPanel from './SessionPanel.vue'

describe('SessionPanel', () => {
  it('displays session name when loaded', async () => {
    const wrapper = mount(SessionPanel, {
      props: { sessionId: 'test-1' },
      global: {
        plugins: [createTestingPinia()],
      },
    })

    // ... assertions
  })

  it('emits close event when close button clicked', async () => {
    const wrapper = mount(SessionPanel, {
      props: { sessionId: 'test-1' },
      global: {
        plugins: [createTestingPinia()],
      },
    })

    await wrapper.find('[data-testid="close-btn"]').trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)
  })
})
```

**IPC mocking:** Tauri's `invoke` is mocked at the IPC wrapper level, not globally.

```typescript
// In tests, mock the IPC module:
vi.mock('@/ipc/session', () => ({
  invokeGetSession: vi.fn().mockResolvedValue({ id: 'test-1', name: 'Test', state: 'Active' }),
  invokeStartSession: vi.fn(),
}))
```

### Tauri IPC Integration Tests

For testing the full Rust->TypeScript round-trip, the Runnable Skeleton (Feature #4) will establish a test harness pattern. The approach:

1. Rust integration tests in `src-tauri/tests/` test the Tauri command handlers with a mock Tauri app context
2. Frontend Vitest tests mock the IPC layer (unit-test level)
3. End-to-end tests (deferred to a later spec) use Tauri's WebDriver testing support

### Coverage Guidelines

Not a hard percentage target. Instead, these must be tested:

- All public trait methods (every method on every trait in `core/`)
- All error paths (every error variant should have a test that triggers it)
- All Tauri commands (at least one happy path + one error path per command)
- All IPC wrappers (type correctness, error mapping)
- All config loading scenarios (defaults, project override, user override, env override)

---

## 12. Enforcement Mechanisms

### Clippy Configuration

```toml
# src-tauri/clippy.toml
avoid-breaking-exported-api = false
```

```rust
// src-tauri/src/lib.rs -- crate-level lint configuration
#![warn(clippy::all)]
#![warn(rust_2018_idioms)]
#![warn(missing_debug_implementations)]
// Graduate to pedantic after codebase stabilizes:
// #![warn(clippy::pedantic)]
```

Key `clippy::all` lints that matter most for Claudius:
- `clippy::wildcard_imports` -- prevents `use module::*` (forces explicit imports)
- `clippy::unused_async` -- catches async functions that don't actually await
- `clippy::needless_pass_by_value` -- encourages borrowing over ownership transfer

### Frontend Linting: Biome

Biome handles both linting and formatting for TypeScript/Vue files (faster than ESLint + Prettier).

```json5
// biome.json (key settings)
{
  "linter": {
    "enabled": true,
    "rules": {
      "suspicious": {
        "noExplicitAny": "error"
      },
      "style": {
        "useConst": "error",
        "noParameterAssign": "error"
      },
      "complexity": {
        "noForEach": "warn"
      }
    }
  },
  "formatter": {
    "indentStyle": "space",
    "indentWidth": 2,
    "lineWidth": 100
  }
}
```

### TypeScript Strict Mode

```json5
// tsconfig.json (key settings)
{
  "compilerOptions": {
    "strict": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "noFallthroughCasesInSwitch": true,
    "forceConsistentCasingInFileNames": true,
    "paths": {
      "@/*": ["./src/*"]
    }
  }
}
```

### CI Checks (Future -- defined here, implemented in infra spec)

| Check | Tool | Blocks Merge? |
|-------|------|---------------|
| Rust compile | `cargo build` | Yes |
| Clippy lints | `cargo clippy -- -D warnings` | Yes |
| Rust tests | `cargo test` | Yes |
| Rust formatting | `cargo fmt -- --check` | Yes |
| Core/Features boundary | `grep` script (see section 3) | Yes |
| TypeScript compile | `bun run type-check` (vue-tsc) | Yes |
| Frontend lints | `bun run lint` (biome) | Yes |
| Frontend tests | `bun run test` (vitest) | Yes |
| specta type generation | Types are up-to-date check | Yes |

### Compile-Time Boundary Enforcement

The module visibility system is the primary enforcement. Additional enforcement layers added as needed:

1. **Now:** Module visibility (`pub`, `pub(crate)`, private) prevents unauthorized access
2. **Now:** Agent instructions in `CLAUDE.md` and `docs/standards.md` state the rules
3. **Soon:** CI grep check catches `use crate::features` in `core/` files
4. **Later:** Cargo workspace split makes the boundary physical (separate crates)

---

## 13. Commit Scopes

Building on Conventional Commits from `CLAUDE.md`, these are the Claudius-specific scopes:

| Scope | Directories | Usage |
|-------|-------------|-------|
| `agent` | `src-tauri/src/core/agent_loop/`, `src-tauri/src/features/agent*/` | Agent loop, TAOR cycle |
| `mcp` | `src-tauri/src/core/mcp/`, `src-tauri/src/features/mcp*/` | MCP client/server |
| `workflow` | `src-tauri/src/core/workflow/`, `src-tauri/src/features/workflow*/` | Workflow orchestration |
| `memory` | `src-tauri/src/core/memory/`, `src-tauri/src/features/memory*/` | Memory system |
| `session` | `src-tauri/src/core/session/`, `src-tauri/src/features/session*/` | Session management |
| `persona` | `src-tauri/src/core/persona/`, `src-tauri/src/features/persona*/` | Persona engine |
| `config` | `src-tauri/src/core/config/`, `claudius.toml` | Configuration |
| `ipc` | `src-tauri/src/commands/`, `src-tauri/src/events/`, `src/ipc/` | IPC layer |
| `ui` | `src/components/`, `src/views/`, `src/assets/` | Frontend UI |
| `store` | `src/stores/` | Pinia stores |
| `db` | Database migrations, rusqlite code | Storage layer |
| `log` | Logging, tracing, observability code | Logging/observability |
| `deps` | `Cargo.toml`, `package.json` | Dependency changes |

**Example commits:**

```
feat(session): add session auto-save on interval
fix(mcp): handle timeout on tool invocation
refactor(ipc): extract typed invoke helper
docs(config): document TOML schema evolution strategy
chore(deps): update tauri to v2.1.0
test(workflow): add gate transition edge cases
```

### PR Conventions

- **Title:** Same format as commit messages -- `<type>(<scope>): <description>`
- **Description must include:**
  - **Summary:** What changed and why (2-3 sentences max)
  - **Test plan:** How it was tested, what commands to run
  - **Spec reference:** Link to the spec task that this PR implements (e.g., `specs/20260306-standards-conventions/tasks.md#T-003`)

---

## 14. File Inventory

Every file this spec creates or modifies:

| File | Action | Purpose |
|------|--------|---------|
| `docs/standards.md` | Create | Full coding standards document (the source of truth) |
| `docs/patterns/rust-error.rs` | Create | Error type reference pattern |
| `docs/patterns/rust-trait.rs` | Create | Trait + impl reference pattern |
| `docs/patterns/vue-component.vue` | Create | Vue component reference pattern |
| `docs/patterns/vue-composable.ts` | Create | Composable reference pattern |
| `docs/patterns/vue-store.ts` | Create | Pinia store reference pattern |
| `docs/patterns/ipc-command.rs` | Create | Tauri command reference pattern |
| `docs/patterns/ipc-wrapper.ts` | Create | Frontend IPC wrapper reference pattern |
| `CLAUDE.md` | Modify | Add Claudius-specific standards summary, commit scopes, file placement rules |

**Note:** Actual source files (`src-tauri/src/**`, `src/**`) are NOT created by this spec. This spec produces documentation and patterns. The Runnable Skeleton (Feature #4) creates the actual project scaffold following these conventions.

---

## 15. Decisions

| ID | Decision | Rationale |
|----|----------|-----------|
| D-001 | `mod.rs` over named module files for multi-file modules | Consistency -- every module barrel is always `mod.rs`. No guessing whether `session.rs` is a leaf module or a barrel. |
| D-002 | `Arc<dyn Trait>` over `Box<dyn Trait>` for DI | Tauri state requires `Send + Sync` and shared ownership. `Arc` provides both. `Box` is for exclusive ownership. |
| D-003 | Separate `commands/` directory from `core/` | Commands are application-boundary code. They import from core but are not core. This keeps the domain layer framework-agnostic. |
| D-004 | Biome over ESLint + Prettier for frontend | Single tool, faster, less config. Biome handles both linting and formatting. The Vue ecosystem support is sufficient. |
| D-005 | Frontend IPC wrappers over direct `invoke()` calls | Type safety, centralized error mapping, single place to mock in tests. Direct `invoke()` scatters untyped strings across the codebase. |
| D-006 | `async_trait` crate for async trait methods | Rust's native async traits have limitations with trait objects and `dyn` dispatch. `async_trait` is the standard workaround and is widely used in the ecosystem. Re-evaluate when Rust stabilizes async fn in traits fully for our use patterns. |
| D-007 | JSON structured logging for production, pretty for dev | JSON is machine-parseable for log aggregation tools. Pretty is human-readable for development. Controlled by config, not code changes. |
| D-008 | Config fields use `serde(default)` everywhere | Partial configs are valid. A project config that only sets `[models]` shouldn't require specifying every logging field. Forward-compatible with new fields. |
| D-009 | No `deny_unknown_fields` on config types | Forward compatibility -- old configs with new Claudius versions shouldn't break. Unknown fields are silently ignored. |
| D-010 | Test doubles over mock frameworks | Explicit mock structs implementing traits are more readable and debuggable than `mockall` macro magic. They're also cheaper to maintain for the patterns we use. Revisit if test double boilerplate becomes burdensome. |

---

## 16. Open Questions

| ID | Question | Impact | Notes |
|----|----------|--------|-------|
| ~~OQ-D1~~ | ~~Should `specta` type generation run as a `build.rs` script or as a Tauri plugin?~~ | DECIDED | **tauri-specta plugin.** Blessed Tauri path, generates command bindings + types in one shot, zero build.rs complexity. Stale-type risk mitigated by a `bun run generate` script for CI and dev use. |
| OQ-D2 | What is the minimum Rust edition and MSRV? | Affects which language features are available | Recommend Rust 2021 edition, MSRV tracking latest stable. No reason to support old toolchains for a new project. |
| OQ-D3 | Should we use `tokio::test` or a custom async test runtime? | Affects test harness setup | `tokio::test` is the standard. Only relevant if we need custom runtime configuration for tests. Default to `tokio::test`. |

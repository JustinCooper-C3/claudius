# Loading Screen — Requirements

> **Status:** DRAFT
> **Phase:** Infrastructure
> **Blocked by:** None
> **Blocks:** None (all future features benefit from loading activity standard)

## Summary

Add a loading/splash screen that displays during app startup, showing a ticker of what the app is doing (e.g., "Discovering projects...", "Loading config...", "Scanning sessions..."). Includes a reusable **loading activity standard** so any feature module can register startup activities without modifying the loading screen itself. The screen disappears once all registered activities complete.

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| Coding Standards | `docs/standards.md` | Module boundaries, event naming, IPC patterns |
| Reference Patterns | `docs/patterns/` | Trait, error, command, component, store templates |
| Event Constants | `src-tauri/src/events/mod.rs` | `claudius:<domain>:<action>` naming convention |
| App Startup | `src-tauri/src/lib.rs` | Current startup sequence (config, tracing, provider, browser discovery) |
| App Root | `src/App.vue` | Current frontend mount and layout |
| Main Entry | `src/main.ts` | Vue app creation and mount |
| Vue Component Pattern | `docs/patterns/vue-component.vue` | Script setup, section ordering |
| Composable Pattern | `docs/patterns/vue-composable.ts` | `use{Name}` convention |
| Store Pattern | `docs/patterns/vue-store.ts` | Pinia setup syntax |
| IPC Wrapper Pattern | `docs/patterns/ipc-wrapper.ts` | Typed invoke wrappers |
| Rust Trait Pattern | `docs/patterns/rust-trait.rs` | Trait-based DI pattern |
| Rust Error Pattern | `docs/patterns/rust-error.rs` | thiserror enum pattern |

## Glossary

| Term | Definition |
|------|------------|
| Loading Activity | A discrete startup task (e.g., "Discovering projects") that reports progress via events |
| Activity Stage | A named phase within the startup sequence, registered by any feature module |
| Loading Ticker | The UI element that displays the current activity name and optional progress |

## Scope Boundaries

**In scope:**
- Loading activity standard (pattern doc + types for registering/reporting activities)
- Backend `startup` domain: `LoadingActivity` type, `StartupOrchestrator` trait, event emission
- Frontend loading overlay component (`LoadingScreen.vue`)
- Tauri event-based progress reporting (`claudius:startup:activity-update`)
- Activities registered by feature modules (config, tracing, browser discovery)
- Loading screen auto-dismiss when all activities complete
- Optional count/progress per activity (e.g., "Discovering projects... 47 found")
- Standards document for adding new loading activities

**Out of scope:**
- Progress bars or percentage-based progress (activities are indeterminate unless they report counts)
- Animated splash art or branding
- Retry/error handling in the loading screen (errors still go to tracing, not the splash)
- Loading screen for non-startup scenarios (e.g., mid-session loading)
- Persisted loading history or performance metrics

**Touches:**
- `crates/claudius-core/src/core/startup/` — new domain (types, error)
- `crates/claudius-core/src/features/startup/` — orchestrator implementation
- `src-tauri/src/events/mod.rs` — new event constants
- `src-tauri/src/lib.rs` — refactor setup() to use orchestrator
- `src/components/LoadingScreen.vue` — new component
- `src/composables/useLoadingScreen.ts` — new composable
- `src/App.vue` — wrap layout in loading gate
- `docs/patterns/loading-activity.md` — new standards doc

## User Stories

### US-1: Loading Ticker During Startup
**As a** user launching Claudius,
**I want to** see what the app is doing during startup,
**so that** I know it hasn't frozen and can gauge how long startup will take.

**Acceptance Criteria:**
- [ ] R-001.1: A full-screen loading overlay appears immediately on app launch
- [ ] R-001.2: The overlay shows the Claudius name/wordmark (plain text, not a logo image)
- [ ] R-001.3: A ticker line displays the current activity name (e.g., "Discovering projects...")
- [ ] R-001.4: Activities that report counts show them inline (e.g., "Discovering projects... 47 found")
- [ ] R-001.5: The ticker updates in real-time as activities start/complete
- [ ] R-001.6: A subtle spinner or pulsing dot indicates ongoing work
- [ ] R-001.7: The overlay disappears with a brief fade-out once all activities complete
- [ ] R-001.8: The app layout beneath is not visible until loading completes (no flash of content)
- [ ] R-001.9: Loading screen uses the existing dark theme variables (bg-primary, text-primary, etc.)

### US-2: Loading Activity Standard
**As a** developer adding a new feature,
**I want** a clear pattern for registering startup activities,
**so that** my feature's initialization shows up in the loading ticker without modifying the loading screen.

**Acceptance Criteria:**
- [ ] R-002.1: A `LoadingActivity` type defines: id (string slug), label (human-readable), optional progress (count)
- [ ] R-002.2: Activities are registered via a `StartupOrchestrator` that tracks registered activities and their completion
- [ ] R-002.3: Each activity emits a Tauri event when it starts, updates progress, and completes
- [ ] R-002.4: Event name follows convention: `claudius:startup:activity-update`
- [ ] R-002.5: Activities can be registered by any feature module in the composition root (`lib.rs` setup)
- [ ] R-002.6: A standards document (`docs/patterns/loading-activity.md`) explains how to add new activities
- [ ] R-002.7: The orchestrator emits a final `claudius:startup:complete` event when all activities finish
- [ ] R-002.8: Activities report status: `pending`, `running`, `completed`, `failed`
- [ ] R-002.9: Failed activities do not block startup — the loading screen still dismisses (errors are logged, not shown in splash)

### US-3: Startup Sequence Coverage
**As a** user,
**I want** the loading screen to cover the full startup sequence,
**so that** I see activity from the moment the app opens until it's ready.

**Acceptance Criteria:**
- [ ] R-003.1: "Loading configuration..." activity covers config loading
- [ ] R-003.2: "Initializing logging..." activity covers tracing subscriber init
- [ ] R-003.3: "Discovering projects..." activity covers project scanner (with count of projects found)
- [ ] R-003.4: "Loading project registry..." activity covers registry load/merge/save
- [ ] R-003.5: Activities execute in a sensible order (config first, then tracing, then browser)
- [ ] R-003.6: The frontend loading screen is visible before any backend activities start (no blank window period)

### US-4: Developer-Tool Aesthetic
**As a** user of a developer tool,
**I want** the loading screen to feel minimal and technical,
**so that** it matches the overall Claudius aesthetic.

**Acceptance Criteria:**
- [ ] R-004.1: Monospace font for the activity ticker
- [ ] R-004.2: Dark background matching the app theme (--color-bg-primary)
- [ ] R-004.3: Text colors using existing theme variables (--color-text-primary, --color-text-secondary)
- [ ] R-004.4: No gradients, shadows, or decorative elements
- [ ] R-004.5: Vertically centered content with generous whitespace
- [ ] R-004.6: Activity text updates with a subtle crossfade (not a jarring snap)

## Design Decisions (Pre-Made)

1. **Event-based, not polling** — frontend listens to Tauri events, never polls a command
2. **Indeterminate by default** — activities don't need to report percentages, just start/update/complete
3. **No error display on splash** — failed activities log to tracing, splash still dismisses
4. **Full-screen overlay** — covers the entire viewport, not a modal or inline element
5. **Orchestrator in Rust** — activity registration and lifecycle managed in backend, frontend is a passive consumer
6. **Standard pattern doc** — `docs/patterns/loading-activity.md` is the canonical reference for adding activities
7. **Fade-out transition** — brief (200-300ms) opacity transition when dismissing, no slide or scale

## Open Questions

None — all design decisions have been made.

## Data Model Impact

No database changes. `LoadingActivity` is a transient type used only during startup — not persisted.

## Review

_Not yet reviewed. Run `/spec-review loading-screen` to analyze this document against the codebase._

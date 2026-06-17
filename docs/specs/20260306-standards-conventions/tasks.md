# Tasks: Standards & Conventions

> **Summary:** 13 tasks | 13 complete | 0 in progress | 0 pending

## Tasks

### T-001: Create the master standards document skeleton
**Status:** [x] complete
**Requirement:** R-001.1, R-001.2, R-001.3, R-001.4, R-001.5
**Description:** Create `docs/standards.md` with the full document structure and the directory layout section. This is the source-of-truth document that all other tasks populate. Write the complete project directory tree (Section 2 from design.md) covering `src-tauri/` and `src/` with two+ levels of depth, the key layout rules (mod.rs convention, max nesting depth, co-located tests, generated directories, commands separation), and the `docs/` directory structure for architecture docs, ADRs, and standards.
**Files:**
- `docs/standards.md` -- create with skeleton headings for all 12 user stories, fully populate the directory layout section
**Acceptance:**
- `docs/standards.md` exists with section headings covering all user stories
- Directory layout section documents both `src-tauri/` (with `core/`, `features/`, `shared/`) and `src/` (with `components/`, `composables/`, `stores/`, `views/`, `types/`, `ipc/`)
- Test co-location rule is stated for both Rust and TypeScript
- `docs/` directory structure is defined (standards, architecture, patterns, ADRs, roadmaps, research)

---

### T-002: Write Rust module boundaries section
**Status:** [x] complete
**Requirement:** R-002.1, R-002.2, R-002.3, R-002.4, R-002.5, R-011.2, R-011.4
**Description:** Populate the Rust module boundaries section of `docs/standards.md`. Document what constitutes `core/` (traits, domain types, error enums, config schema, observability interfaces), what constitutes `features/` (concrete implementations, integration adapters), and the `shared/` module (pure utilities with zero domain knowledge). Include the dependency direction diagram from design Section 3. Document the enforcement mechanism: module visibility as primary, CI grep check as secondary, future cargo workspace split as tertiary. State the deterministic file placement rule so agents can derive paths from feature names.
**Files:**
- `docs/standards.md` -- populate the module boundaries section
**Acceptance:**
- Core definition lists: agent loop traits, MCP traits, memory traits, error types, config, observability interfaces
- Features definition lists: workflow node impls, persona impls, tool impls, integration adapters
- Shared definition lists: ID types, timestamp utilities, string helpers -- with the rule "zero domain knowledge"
- "core cannot import from features" rule is documented with enforcement mechanism
- CI grep check command is included: `! grep -rn "use crate::features" src/core/`
- Agent file placement rule: feature name -> `src-tauri/src/features/<name>/`

---

### T-003: Write Rust coding conventions section
**Status:** [x] complete
**Requirement:** R-003.1, R-003.2, R-003.3, R-003.4, R-003.5, R-003.6, R-011.1, R-011.5
**Description:** Populate the Rust coding conventions section of `docs/standards.md`. Cover module naming (snake_case, one per domain concept), file organization (mod.rs vs named files, max 3 levels nesting), visibility rules (private default, pub(crate), pub), naming conventions (PascalCase types, snake_case functions, SCREAMING_SNAKE_CASE constants), import ordering (std, external, crate-internal, self-module), barrel re-export pattern, and struct/enum conventions (Debug derive, serde + specta for IPC types, builder pattern threshold). Include the trait-name-to-file mapping convention for agent predictability.
**Files:**
- `docs/standards.md` -- populate the Rust conventions section
**Acceptance:**
- Module naming: snake_case, one module per domain concept
- File org: mod.rs for multi-file modules, single named file for leaf modules, max 3 levels from `src/`
- Visibility table: private default, pub(crate) for cross-module, pub for public API, pub(super) rarely
- Naming table: PascalCase types, snake_case functions, SCREAMING_SNAKE_CASE constants
- Import ordering with example: std -> external -> crate-internal -> self-module
- Barrel re-export pattern with example
- Trait name -> file location mapping (e.g., `SessionManager` -> `core/session/traits.rs`)

---

### T-004: Write Rust error handling section
**Status:** [x] complete
**Requirement:** R-004.1, R-004.2, R-004.3, R-004.4, R-004.5, R-004.6, R-011.3
**Description:** Populate the error handling section of `docs/standards.md`. Document the thiserror/anyhow strategy (thiserror for domain, anyhow only at app boundaries), per-module error enum requirement with the predictable naming rule (module `mcp` -> `McpError`), error code field convention, error conversion rules (#[from] vs .map_err()), Tauri command error serialization (CommandError struct with code/message/details, detail redaction for sensitive errors), and the module-level Result<T> alias pattern.
**Files:**
- `docs/standards.md` -- populate the error handling section
**Acceptance:**
- thiserror for library errors, anyhow at boundaries only -- documented
- Per-module error enums required with predictable naming
- Error code field or variant for programmatic matching -- documented
- Conversion rules table: #[from] for 1:1, .map_err() for context, anyhow::Context at boundaries
- CommandError struct pattern for Tauri IPC serialization with redaction rule
- Module-level `type Result<T> = std::result::Result<T, ModuleError>` pattern documented

---

### T-005: Write Vue/TypeScript conventions section
**Status:** [x] complete
**Requirement:** R-005.1, R-005.2, R-005.3, R-005.4, R-005.5, R-005.6, R-005.7
**Description:** Populate the Vue/TypeScript conventions section of `docs/standards.md`. Document component naming (PascalCase, multi-word, Base/The prefixes), script setup + Composition API mandate, composable conventions (use{Name} prefix, return typed objects, co-location rules), Pinia store conventions (setup syntax, use{Domain}Store naming, stores call IPC wrappers not invoke), TypeScript strict mode + any prohibition, @claudius/* namespace, and frontend import ordering (vue, external, internal, types).
**Files:**
- `docs/standards.md` -- populate the Vue/TypeScript conventions section
**Acceptance:**
- Component naming with prefix table (Base, The, none)
- `<script setup lang="ts">` mandate, Options API prohibited
- Composable rules: use{Name}, return objects not tuples, co-location guidance
- Store rules: defineStore setup syntax, use{Domain}Store, no direct invoke()
- TypeScript strict mode required, `any` prohibited with exception process
- @claudius/* namespace noted
- Import ordering with example: vue -> external -> internal -> types

---

### T-006: Write IPC cross-boundary patterns section
**Status:** [x] complete
**Requirement:** R-006.1, R-006.2, R-006.3, R-006.4, R-006.5
**Description:** Populate the IPC type safety and cross-boundary patterns section of `docs/standards.md`. Document the specta integration (Rust structs -> TypeScript interfaces via build), Tauri command conventions (where commands live, registration, snake_case Rust / camelCase TS naming), event naming convention (claudius:<domain>:<action>), typed IPC wrapper pattern (src/ipc/ directory, typedInvoke helper, domain-specific wrappers), and error propagation across the IPC boundary (CommandError -> ClaudiusIpcError mapping).
**Files:**
- `docs/standards.md` -- populate the IPC patterns section
**Acceptance:**
- specta type generation flow documented (Rust -> build -> TypeScript in src/types/generated/)
- Command definition conventions: location in src-tauri/src/commands/, registration pattern, naming
- Event naming: `claudius:<domain>:<action>` format with examples
- Typed IPC wrapper pattern: typedInvoke, domain wrappers, never call invoke() directly
- IPC error propagation: CommandError (Rust) -> ClaudiusIpcError (TypeScript)

---

### T-007: Write logging and observability conventions section
**Status:** [x] complete
**Requirement:** R-007.1, R-007.2, R-007.3, R-007.4, R-007.5, R-007.6, R-007.7
**Description:** Populate the logging and observability section of `docs/standards.md`: tracing crate standard, log levels table, structured fields, span conventions, dev/prod formats, frontend unified logging, and observability hooks.
**Files:**
- `docs/standards.md` -- populate the logging/observability section
**Acceptance:**
- Logging: tracing is standard, log levels defined with examples, structured fields required, span rules, dev (pretty) vs prod (JSON), frontend logs forwarded via Tauri events, observability hooks mentioned

---

### T-008: Write configuration management conventions section
**Status:** [x] complete
**Requirement:** R-008.1, R-008.2, R-008.3, R-008.4, R-008.5, R-008.6, R-008.7
**Description:** Populate the configuration management section of `docs/standards.md`: three layers with precedence, TOML format, config validation, file locations, sensitive config handling, and schema evolution strategy.
**Files:**
- `docs/standards.md` -- populate the configuration management section
**Acceptance:**
- Config: three layers documented with precedence, TOML format, validation strategy, file locations per platform, secrets never in project config, config_version migration strategy

---

### T-009: Write trait-based DI patterns section
**Status:** [x] complete
**Requirement:** R-009.1, R-009.2, R-009.3, R-009.4, R-009.5
**Description:** Populate the trait-based DI patterns section of `docs/standards.md`: traits in core, impls in features, Arc<dyn Trait> with Send+Sync, composition root, test doubles over mock frameworks, and the no-container rationale.
**Files:**
- `docs/standards.md` -- populate the DI patterns section
**Acceptance:**
- DI: traits in core, impls in features, Arc<dyn Trait> with Send+Sync, composition root in app.rs, test doubles over mock frameworks, no-container rationale

---

### T-010: Write testing conventions section
**Status:** [x] complete
**Requirement:** R-010.1, R-010.2, R-010.3, R-010.4, R-010.5, R-010.6, R-010.7
**Description:** Populate the testing conventions section of `docs/standards.md`: Rust unit/integration patterns, Vue/Vitest co-location, naming conventions, DI-based isolation, IPC integration test approach, and coverage guidelines.
**Files:**
- `docs/standards.md` -- populate the testing conventions section
**Acceptance:**
- Testing: Rust #[cfg(test)] co-located, integration in tests/, Vitest co-located, naming conventions for both, DI isolation, coverage guidelines (traits, errors, commands, IPC)

---

### T-011: Write commit scopes and code review section
**Status:** [x] complete
**Requirement:** R-012.1, R-012.2, R-012.3
**Description:** Populate the commit and code review standards section of `docs/standards.md`. Document the Claudius-specific commit scopes (agent, mcp, workflow, memory, session, persona, config, ipc, ui, store, db, log, deps) with directory mappings, example commits, and the PR conventions (title format, required description sections: summary, test plan, spec reference).
**Files:**
- `docs/standards.md` -- populate the commit/review section
**Acceptance:**
- Scope table with all 13 scopes and their directory mappings
- Example commits covering multiple types and scopes
- PR conventions: title format matches commit format, description requires summary + test plan + spec reference

---

### T-012: Create reference pattern files
**Status:** [x] complete
**Requirement:** R-004.2, R-004.5, R-009.1, R-009.2, R-005.2, R-005.3, R-005.4, R-006.1, R-006.4, R-011.1, R-011.3
**Description:** Create the `docs/patterns/` directory with seven reference pattern files that agents copy-paste as starting points. Each file should be a self-contained, well-commented template matching the conventions defined in `docs/standards.md`. These are documentation artifacts, not compilable source -- they serve as canonical examples.
**Files:**
- `docs/patterns/rust-error.rs` -- error enum with thiserror, per-module Result alias, CommandError conversion
- `docs/patterns/rust-trait.rs` -- trait definition in core with async_trait, Send+Sync, barrel export, mock impl in #[cfg(test)]
- `docs/patterns/vue-component.vue` -- script setup + lang="ts", import ordering, props/emits, composable usage, scoped styles
- `docs/patterns/vue-composable.ts` -- use{Name} pattern, typed return object, error handling, cleanup
- `docs/patterns/vue-store.ts` -- defineStore setup syntax, use{Domain}Store naming, IPC wrapper calls
- `docs/patterns/ipc-command.rs` -- Tauri #[command] with specta, thin handler pattern, State injection, error mapping
- `docs/patterns/ipc-wrapper.ts` -- typedInvoke, domain-specific wrapper functions, typed event listeners
**Acceptance:**
- All seven files exist in `docs/patterns/`
- Each file has comments explaining the pattern and which conventions it demonstrates
- Rust patterns use thiserror, async_trait, specta, tracing as appropriate
- Vue/TS patterns use script setup, Composition API, typed props/emits
- Patterns are consistent with what `docs/standards.md` describes

---

### T-013: Update CLAUDE.md with Claudius-specific standards
**Status:** [x] complete
**Requirement:** R-001.1, R-002.3, R-011.1, R-011.2, R-011.3, R-011.4, R-011.5, R-012.1
**Description:** Update `CLAUDE.md` to add a condensed Claudius-specific standards section that agents read for quick reference. This is NOT a copy of `docs/standards.md` -- it is a summary with pointers. Include: file placement rules (deterministic path derivation), module boundary rules (core/features/shared one-liner), error naming convention (module -> ModuleError), barrel export rule, commit scopes list, and a pointer to `docs/standards.md` for full details. Also update the Documentation Reference table with the new `docs/standards.md` and `docs/patterns/` entries.
- Note that `tokens.ts`, `container.ts`, and DI-container namespace conventions from other projects do NOT apply to Claudius. Claudius uses trait-based DI (no container) and `@claudius/*` namespace.
**Files:**
- `CLAUDE.md` -- modify to add Claudius standards summary, update Documentation Reference table
**Acceptance:**
- CLAUDE.md has a "Claudius Standards (Quick Reference)" section or similar
- File placement rule: feature `X` -> `src-tauri/src/features/X/`, trait `XManager` -> `core/x/traits.rs`
- Module boundary one-liner: core (traits/types) <- features (impls) -> shared (utilities); core never imports features
- Error naming: module `foo` -> `FooError`
- Barrel export rule stated
- Commit scopes listed
- Documentation Reference table updated with `docs/standards.md` and `docs/patterns/`
- Section includes explicit pointer: "See `docs/standards.md` for full conventions"

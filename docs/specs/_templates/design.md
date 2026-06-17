# Design: {{FEATURE_NAME}}

## Technical Overview

_High-level summary of the technical approach. How does this feature fit into the existing architecture?_

## Prerequisites

_List other specs that must be completed before this feature can be implemented. Write "None" if not applicable._

| Spec | Status | Why Required |
|------|--------|--------------|
| None | - | - |

## Architecture References

_List all project documentation consulted during design. Include documents from CLAUDE.md's Documentation Reference table plus any additional sources discovered. Agents must actively search for and catalog these._

| Document | Location | Relevance |
|----------|----------|-----------|
| _Document name_ | _path or URL_ | _How it informs this design_ |

## Technical Approach

### Section 1: _Component/Layer Name_

_Describe the implementation approach for this component._

**Key details:**
- _Detail 1_
- _Detail 2_

### Section 2: _Component/Layer Name_

_Describe the implementation approach for this component._

## File Inventory

| File | Action | Description |
|------|--------|-------------|
| `path/to/file.ext` | Create | _What this file does_ |
| `path/to/existing.ext` | Modify | _What changes are needed_ |

## Data Model Changes

_Describe any database schema changes, new models, or data structure modifications. Write "None" if not applicable._

## API Changes

_Describe any new or modified API endpoints, request/response formats. Write "None" if not applicable._

## Test Strategy

_How will this feature be tested? Define the test approach for each layer._

### Unit Tests

| File to Test | Test File | What to Test |
|-------------|-----------|-------------|
| `path/to/module.ts` | `path/to/module.spec.ts` | _Key behaviors, edge cases, error paths_ |

### Test Helpers

_New test factories, mocks, or utilities needed. Add to `src/test/factories.ts` for shared factories._

| Helper | Location | Purpose |
|--------|----------|---------|
| _`makeEntity()`_ | `src/test/factories.ts` | _Factory for EntityType with sensible defaults_ |

### What NOT to Test

- _Pure template/layout components with no logic_
- _Direct Tauri IPC calls (mock at the IPC layer)_
- _HTML5 drag-and-drop events (manual + E2E only)_

## Key Decisions

| # | Decision | Choice | Alternatives Considered | Rationale |
|---|----------|--------|------------------------|-----------|
| 1 | _Decision point_ | _Chosen approach_ | _Other options_ | _Why this choice_ |

## Risks & Mitigations

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| _Risk description_ | High/Med/Low | High/Med/Low | _How to address_ |

## Review

_Not yet reviewed. Run `/spec-review <feature>` to analyze this document against the codebase._

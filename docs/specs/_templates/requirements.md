# Feature: {{FEATURE_NAME}}

## Overview

_One-paragraph summary of the feature and the problem it solves._

## Glossary

_Define domain-specific terms used in this spec. Remove this section if not needed._

| Term | Definition |
|------|------------|
| _Term 1_ | _Definition_ |
| _Term 2_ | _Definition_ |

## User Stories

### US-001: _Story title_
**As a** _role_,
**I want** _capability_,
**So that** _benefit_.

**Acceptance Criteria:**
- [ ] R-001.1: _Criterion 1_
- [ ] R-001.2: _Criterion 2_
- [ ] R-001.3: _Criterion 3_

### US-002: _Story title_
**As a** _role_,
**I want** _capability_,
**So that** _benefit_.

**Acceptance Criteria:**
- [ ] R-002.1: _Criterion 1_
- [ ] R-002.2: _Criterion 2_

## Testing Requirements

_What needs to be tested? Spec writers must define testing expectations for each feature area._

| Area | Test Type | Description |
|------|-----------|-------------|
| _Module/component_ | Unit | _What logic needs unit tests_ |
| _Integration point_ | Integration | _What cross-module interactions need testing_ |

**Testing rules:**
- Every new module with logic (not pure templates) must have co-located unit tests
- Test files follow `<name>.spec.ts` convention, co-located with source
- Shared test factories go in `src/test/factories.ts`
- Mock external dependencies (IPC, localStorage, Tauri APIs), not internal modules

## Out of Scope

- _Explicitly excluded item 1_
- _Explicitly excluded item 2_

## Dependencies

- _External system, library, or feature dependency_

## Architecture References

_List all project documentation relevant to this feature. Discovered during research -- agents must actively search for and catalog these._

| Document | Location | Relevance |
|----------|----------|-----------|
| _Document name_ | _path or URL_ | _How it relates to this feature_ |

## Open Questions

- [ ] _Unresolved question 1_
- [ ] _Unresolved question 2_

## Review

_Not yet reviewed. Run `/spec-review <feature>` to analyze this document against the codebase._

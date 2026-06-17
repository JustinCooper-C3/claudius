---
name: spec-review
description: Review a spec against the codebase for conflicts, standards compliance, and architectural alignment
arguments: feature - the feature name, e.g. user-auth; --phase <requirements|design|tasks> - override auto-detection of which phase to review
user_invocable: true
---

# /spec-review <feature> [--phase <phase>]

Review a spec document against the actual codebase to flag conflicts, duplication, standards issues, and missed architectural opportunities. Findings are written into a `## Review` section in the reviewed document.

## Instructions

When the user runs `/spec-review <feature> [--phase <phase>]`:

1. **Parse arguments:**
   - Feature name is required (error if missing)
   - `--phase <requirements|design|tasks>` is optional -- overrides auto-detection

2. **Resolve the spec path:**
   ```bash
   bash .claude/scripts/resolve-spec.sh <feature>
   ```
   - If exit code 0: use the returned path
   - If exit code 1: error -- no spec found. Suggest `/spec-new <feature>` first.
   - If exit code 2: multiple matches found -- show them and ask the user to disambiguate

3. **Determine the phase to review:**

   If `--phase` was provided, use that phase. Otherwise, auto-detect by checking which documents exist (in reverse order):

   - If `<resolved-path>/tasks.md` exists -> review tasks
   - If `<resolved-path>/design.md` exists (no tasks.md) -> review design
   - If `<resolved-path>/requirements.md` exists (no design.md) -> review requirements
   - If none exist -> error: "No spec documents found. Run `/spec-new <feature>` to create one."

4. **Validate the target document exists:**
   - Confirm the document for the selected phase exists at `<resolved-path>/<phase>.md`
   - If not, error and suggest the appropriate creation command

5. **Fork the spec-reviewer agent** to perform the review:
   - Pass the feature name, resolved path, and the phase to review
   - The agent reads the target document plus all prior phase documents
   - The agent searches the codebase for conflicts, duplication, and standards issues
   - The agent writes or replaces the `## Review` section in the target document
   - Use the agent definition at `.claude/agents/spec-reviewer.md`

6. **Report to the user:**
   - Show the review status (REVIEWED or NEEDS CHANGES)
   - Show finding counts by category (conflicts, standards issues, duplication, etc.)
   - List top action items from the Recommendations section
   - Suggest next step based on status:
     - REVIEWED: proceed to next phase or start implementation
     - NEEDS CHANGES: address findings and re-run `/spec-review <feature>`

## Examples

```
# Auto-detect phase (reviews most recent document)
User: /spec-review user-auth
Claude: Resolving spec path for "user-auth"...
        Found: specs/20260216-1234-user-auth/
        Auto-detected phase: design (design.md exists, no tasks.md)

        Review complete:
          Status: NEEDS CHANGES
          Findings: 2 conflicts, 1 standards issue, 3 architectural opportunities
          Top actions:
            1. File `src/auth/validator.ts` already exists -- design marks it as Create
            2. Design introduces custom error format; project uses standard ErrorResponse pattern
            3. Consider using existing `src/middleware/auth.ts` instead of new auth layer

        Address findings in design.md, then re-run:
          /spec-review user-auth

# Explicit phase override
User: /spec-review user-auth --phase requirements
Claude: Resolving spec path for "user-auth"...
        Found: specs/20260216-1234-user-auth/
        Reviewing: requirements.md

        Review complete:
          Status: REVIEWED
          Findings: 1 minor note
          No action items -- requirements look good.

        Ready for next step:
          /spec-design user-auth

# Re-review (replaces existing Review section)
User: /spec-review user-auth
Claude: Resolving spec path for "user-auth"...
        Found: specs/20260216-1234-user-auth/
        Auto-detected phase: design
        Note: Replacing existing Review section with fresh analysis.

        Review complete:
          Status: REVIEWED
          No findings -- all issues addressed.

        Ready for next step:
          /spec-tasks user-auth
```

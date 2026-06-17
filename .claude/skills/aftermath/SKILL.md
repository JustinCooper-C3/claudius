---
name: aftermath
description: Generate a lightweight post-hoc spec documenting what changed, why, and decisions made
arguments: topic - short kebab-case name for the change, e.g. segmentation-routing
user_invocable: true
---

# /aftermath <topic>

Generate a lightweight **aftermath spec** that documents a change after it has been made. This is not a planning tool -- it captures decisions, rationale, and impact post-hoc.

## Instructions

When the user runs `/aftermath <topic>`:

1. **Parse arguments:**
   - Topic name is required (error if missing)
   - Should be kebab-case (warn if not)

2. **Gather context automatically:**
   - Run `git diff HEAD~1 --stat` to see what files changed in the last commit
   - Run `git log -1 --format="%s%n%n%b"` to get the last commit message
   - Run `git diff HEAD~1` to see the actual changes
   - If the working tree has uncommitted changes, also run `git diff --stat` and `git diff` to capture those
   - Read any files that were significantly modified to understand the full picture

3. **Ask the user for context:**
   - "What prompted this change?" (unless obvious from the diff)
   - "Were there any alternatives you considered or rejected?"
   - "Anything else worth documenting?"
   - Keep it conversational -- skip questions if the answers are already clear from context

4. **Generate the aftermath document:**
   - Resolve the output path: `docs/specs/aftermath/YYYYMMDD-<topic>.md`
   - Create the directory if needed: `mkdir -p docs/specs/aftermath/`
   - Write the document using the template structure below

5. **Report to the user:**
   - Show the file path
   - Show a brief summary of what was captured
   - Mention they can edit the file to add/adjust anything

## Template Structure

```markdown
# Aftermath: <Title>

**Date:** YYYY-MM-DD
**Commit:** <short-hash> <commit-subject>

## Summary

One to two sentences describing what changed at a high level.

## Motivation

Why this change was needed. What problem or inconsistency it addresses.

## Changes

| File | What changed |
|------|-------------|
| `path/to/file` | Brief description |

## Decisions

- **Decision:** What was decided
  **Rationale:** Why this choice was made over alternatives

(Repeat for each meaningful decision. Skip this section if the change was straightforward with no real decision points.)

## Impact

What this change affects downstream -- other modules, routes, components, or future work that should be aware of this change.
```

## Examples

```
User: /aftermath segmentation-routing
Claude: Looking at recent changes...

        Last commit: fix(frontend): separate segmentation and dataset studio routes
        Files changed: 3 (router/index.ts, AppNav.vue, DatasetStudioView.vue)

        What prompted this change? (or I can infer from the diff)
User: segmentation was living under /dataset with no nav item, needed its own route

Claude: Created docs/specs/aftermath/20260220-segmentation-routing.md

        Captured:
        - Separated /dataset route into /segmenter and /datasets
        - Added Segmentation nav item
        - Created DatasetStudioView placeholder

        Feel free to edit the file to adjust anything.
```

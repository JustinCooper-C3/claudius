---
name: task-run
description: Start working on a specific task from a feature spec
arguments: feature - the feature name; task-id - the task ID, e.g. T-003
user_invocable: true
---

# /task-run <feature> <task-id>

Start implementing a specific task from a feature spec.

## Instructions

When the user runs `/task-run <feature> <task-id>`:

1. **Validate inputs:**
   - Feature name must be provided
   - Task ID must be provided (e.g., T-003)

2. **Resolve the spec path:**
   ```bash
   bash .claude/scripts/resolve-spec.sh <feature>
   ```
   - If exit code 0: use the returned path
   - If exit code 1: error -- no spec found
   - If exit code 2: multiple matches found -- show them and ask the user to disambiguate

3. **Check for conflicts:**
   ```bash
   bash .claude/scripts/find-active-spec.sh
   ```
   - If another task is already `[~]`, STOP and tell the user to finish it first (or use `/task-done`)
   - Only ONE task may be in-progress at a time across all specs

4. **Read all spec files** (mandatory -- do NOT skip):
   - Read `<resolved-path>/requirements.md` -- understand the feature requirements
   - Read `<resolved-path>/design.md` -- understand the technical approach
   - Read `<resolved-path>/tasks.md` -- understand the full task context
   - Read `CLAUDE.md` Documentation Reference table for project-wide standards
   - Read any documents cited in the design's Architecture References table or the task's Details field that are relevant to the specific task being implemented

5. **Locate the task:**
   - Find the task block matching the provided task ID
   - Verify it is currently `[ ]` (pending) -- error if `[x]`, `[-]`, or `[~]`
   - Check that all dependencies (Depends on) are `[x]` complete

6. **Mark the task in-progress:**
   - Check the `$CLAUDE_SESSION_ID` environment variable
   - If set: write `[~:$CLAUDE_SESSION_ID]` as the status (e.g., `[~:a1b2c3d4]`)
   - If not set: write `[~]` as the status (legacy behavior)
   - Update the task's status line in `<resolved-path>/tasks.md`
   - Update the summary line

7. **Implement the task:**
   - Follow the design document's technical approach
   - Work on only the files specified in the task
   - Follow project conventions from CLAUDE.md
   - Write implementation code, then tests if specified

8. **After implementation, STOP:**
   - Report what was implemented
   - List files created or modified
   - Note any issues or deviations from the design
   - Wait for user review before proceeding

## Important
- This runs in the MAIN conversation context (not forked) so the user can interact
- Do NOT mark the task `[x]` -- that happens via `/task-done` after user review

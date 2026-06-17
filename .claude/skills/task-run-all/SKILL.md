---
name: task-run-all
description: Run all pending tasks for a feature spec sequentially without stopping for review
arguments: feature - the feature name, e.g. foundation
user_invocable: true
---

# /task-run-all <feature>

Run all pending tasks for a feature spec sequentially, delegating each task to a child agent and only stopping on failure, user decisions, or when all tasks are complete.

## Instructions

When the user runs `/task-run-all <feature>`:

1. **Validate inputs:**
   - Feature name must be provided

2. **Resolve the spec path:**
   ```bash
   bash .claude/scripts/resolve-spec.sh <feature>
   ```
   - If exit code 0: use the returned path
   - If exit code 1: error -- no spec found
   - If exit code 2: multiple matches found -- show them and ask the user to disambiguate

3. **Check for active tasks:**
   ```bash
   bash .claude/scripts/find-active-spec.sh
   ```
   - If a task is already `[~]` **in the same feature**: ask the user whether to continue from that task or stop
   - If a task is already `[~]` **in a different feature**: STOP and tell the user to finish it first

4. **Read all spec files** (mandatory -- do NOT skip):
   - Read `<resolved-path>/requirements.md` -- understand the feature requirements
   - Read `<resolved-path>/design.md` -- understand the technical approach
   - Read `<resolved-path>/tasks.md` -- understand the full task context and dependencies
   - Read `CLAUDE.md` -- understand project conventions

5. **Begin the task loop:**

   Repeat the following until all tasks are complete or a stop condition is hit:

   **a. Find the next eligible task:**
   - Re-read `<resolved-path>/tasks.md` to get fresh state
   - Find the first task with status `[ ]` whose dependencies (Depends on) are all `[x]` complete
   - If no `[ ]` tasks remain: all done -- go to step 6
   - If `[ ]` tasks exist but none have satisfied dependencies: blocked -- go to step 6

   **b. Mark the task in-progress:**
   - Check the `$CLAUDE_SESSION_ID` environment variable
   - If set: write `[~:$CLAUDE_SESSION_ID]` as the status (e.g., `[~:a1b2c3d4]`)
   - If not set: write `[~]` as the status (legacy behavior)
   - Update the task's status line in tasks.md
   - Update the summary line (increment in-progress, decrement pending)

   **c. Delegate implementation to a child agent:**
   - Use the `Task` tool with `subagent_type: "general-purpose"` to spawn a child agent
   - Pass the child agent a prompt containing:
     - The full task-executor agent protocol (from `.claude/agents/task-executor.md`)
     - The resolved spec path
     - The specific task ID to implement
     - Instruction to NOT mark the task `[x]` -- the parent handles status updates
     - Instruction to return a structured result (see Child Agent Contract below)
   - The child agent does all implementation work: reading specs, writing code, running tests

   **d. Process the child agent's result:**
   - **SUCCESS**: The child agent reports all "Done when" criteria are met
     - Mark the task `[x]` in tasks.md
     - Update the summary line (increment complete, decrement in-progress)
     - Report progress: "Completed T-XXX (task title) -- N/M tasks done"
     - Continue to next iteration
   - **FAILURE**: The child agent reports a build error, test failure, or verification failure
     - Leave the task as `[~]`
     - Surface the exact error message from the child agent to the user
     - STOP the loop immediately
   - **NEEDS_USER_DECISION**: The child agent encountered ambiguity, missing design guidance, or a choice that requires user input
     - Leave the task as `[~]`
     - Surface the exact question or decision needed from the child agent to the user
     - STOP the loop immediately and wait for user response
   - **PARTIAL**: The child agent completed some work but could not finish
     - Leave the task as `[~]`
     - Surface what was completed and what remains
     - STOP the loop immediately

6. **Final report:**
   - Show total tasks completed in this run
   - Show overall progress (e.g., "15/19 tasks complete")
   - If stopped due to failure: show the error and which task failed
   - If stopped for user decision: show the question and what decision is needed
   - If blocked: list which tasks are blocked and what they depend on
   - Suggest next steps:
     - `/task-list <feature>` to review remaining tasks
     - `/task-run-all <feature>` to resume after resolving the issue
     - `/spec-status` for overall dashboard

## Child Agent Contract

The child agent MUST return a result in one of these categories. Instruct the child agent to clearly state which category its result falls into:

- **SUCCESS** -- All "Done when" criteria verified. Include: list of files created/modified.
- **FAILURE** -- Implementation or verification failed. Include: exact error output, what was attempted, files modified (if any).
- **NEEDS_USER_DECISION** -- A decision is required that is not covered by the spec or design doc. Include: the specific question, the options if known, and why the design doc doesn't cover it.
- **PARTIAL** -- Some work was done but the task cannot be fully completed. Include: what was done, what remains, why it couldn't finish.

## Child Agent Prompt Template

When spawning the child agent, use this prompt structure:

```
You are a task executor. Follow the task-executor agent protocol below.

## Protocol
[contents of .claude/agents/task-executor.md]

## Your Assignment
- Spec path: <resolved-path>
- Task ID: <task-id>
- The task is already marked [~] or [~:SESSION_ID] in tasks.md -- do NOT update task status yourself.

## Important
- Read ALL spec files before writing any code
- Read CLAUDE.md for project conventions
- Follow the design document exactly
- Implement code first, then tests
- Do NOT mark the task [x] -- the parent orchestrator handles status

## Result Format
When done, clearly state your result as one of:
- SUCCESS: [what was done, files modified]
- FAILURE: [what failed, exact error output]
- NEEDS_USER_DECISION: [what decision is needed and why]
- PARTIAL: [what was done, what remains]
```

## Stop Conditions

The loop MUST stop immediately when any of these occur:

- **All tasks complete** -- success, report final summary
- **Child agent returns FAILURE** -- surface the error, leave task as `[~]`, report to user
- **Child agent returns NEEDS_USER_DECISION** -- surface the question, leave task as `[~]`, wait for user
- **Child agent returns PARTIAL** -- surface what remains, leave task as `[~]`, report to user
- **Blocked tasks** -- remaining `[ ]` tasks have unsatisfied dependencies (deps not `[x]`)

## Important

- The parent agent is an **orchestrator only** -- it does NOT write implementation code itself
- All implementation work is delegated to child agents via the Task tool
- The parent handles: spec resolution, task state management, progress tracking, error surfacing
- Child agent errors and questions MUST be surfaced verbatim to the user -- do not suppress or summarize away details
- When stopped for a user decision, WAIT for the user to respond before continuing
- Always re-read tasks.md before each iteration to get fresh state
- After resolving an issue (user provides a decision, or a fix is applied), the user can run `/task-run-all <feature>` again to resume

## Example

```
User: /task-run-all foundation

Claude: Resolving spec path for "foundation"...
        Found: specs/20260216-foundation/

        Reading spec files...
        19 tasks total, 3 complete, 16 pending

        Starting task loop...

        Delegating T-004 (Configure ESLint flat config) to child agent...
        Completed T-004 (Configure ESLint flat config) -- 4/19 tasks done

        Delegating T-005 (Set up Tailwind CSS) to child agent...
        Completed T-005 (Set up Tailwind CSS) -- 5/19 tasks done

        Delegating T-006 (Create DI container) to child agent...
        STOPPED -- child agent needs a decision:

        "The design doc specifies using InversifyJS for DI, but the
        package.json already has tsyringe installed. Which DI library
        should be used?"

        Resolve this and run `/task-run-all foundation` to resume.
```

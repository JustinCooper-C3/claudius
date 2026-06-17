---
name: roadmap
description: Create and manage multi-spec roadmaps for major features and milestones
arguments: new <name> - create a new roadmap; list - show all roadmaps; open <name> - show path; edit <name> - update existing
user_invocable: true
---

# Roadmap Skill

Creates and manages multi-spec roadmaps that plan major features spanning multiple specs. Roadmaps live in `docs/roadmaps/<name>/` and contain a high-level feature plan, domain analysis, and platform inventory.

## Commands

| Command | Description |
|---------|-------------|
| `/roadmap new <name>` | Create a new roadmap |
| `/roadmap list` | Show all existing roadmaps |
| `/roadmap open <name>` | Display roadmap path for opening |
| `/roadmap edit <name>` | Update an existing roadmap |

## Workflow Instructions

### When user invokes `/roadmap new <name>`:

1. **Parse arguments:**
   - Name is required (error if missing)
   - Convert to kebab-case for directory name
   - Check that `docs/roadmaps/<name>/` does not already exist (error if it does)

2. **Ask the user about scope:**
   - What is the goal or milestone this roadmap covers?
   - What features should be included? (list the major capabilities)
   - Are there any constraints or priorities to keep in mind?
   - Keep it conversational -- skip questions if the answers are already clear from context

3. **Fork the roadmap-writer agent:**
   - Use the Task tool to launch the `roadmap-writer` agent (`.claude/agents/roadmap-writer.md`)
   - Pass the roadmap name, goal, features list, and any constraints the user provided
   - The agent will research the codebase and generate all three documents

4. **Report results:**
   - Show the output directory path: `docs/roadmaps/<name>/`
   - List the three files created: `roadmap.md`, `domain-analysis.md`, `platform-inventory.md`
   - Highlight any open questions from the roadmap for the user to review
   - Suggest the user review open questions and adjust as needed

### When user invokes `/roadmap list`:

1. Glob for `docs/roadmaps/*/roadmap.md`
2. Extract roadmap names from directory paths
3. For each roadmap, read the first 5 lines of `roadmap.md` to get the goal
4. Display a formatted table with name and goal

### When user invokes `/roadmap open <name>`:

1. Resolve the roadmap directory: `docs/roadmaps/<name>/`
2. Verify it exists (error if not)
3. Display the full path to `roadmap.md` for the user to open

### When user invokes `/roadmap edit <name>`:

1. Resolve the roadmap directory: `docs/roadmaps/<name>/`
2. Verify it exists (error if not)
3. Read the existing `roadmap.md`
4. Discuss what changes the user wants to make
5. Apply edits to the relevant files (`roadmap.md`, `domain-analysis.md`, and/or `platform-inventory.md`)

## File Location

- Output: `docs/roadmaps/<name>/`
  - `roadmap.md` -- high-level features, dependencies, open questions
  - `domain-analysis.md` -- entities, relationships, key operations and data flows, file structure
  - `platform-inventory.md` -- snapshot of what's already built

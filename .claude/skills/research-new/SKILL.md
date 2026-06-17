---
name: research-new
description: Create a research project and start the purpose doc riffing session
arguments: topic - the topic name in kebab-case, e.g. agent-memory-system; --description <text> - optional one-liner to seed the purpose doc
user_invocable: true
---

# /research-new <topic> [--description <text>]

Create a new research project directory and scaffold the **01-purpose.md** document. Then start a conversational riffing session with the user to fill it out collaboratively.

## Instructions

When the user runs `/research-new <topic> [--description <text>]`:

1. **Parse arguments:**
   - Topic name is required (error if missing)
   - Must be kebab-case (warn if not)
   - `--description <text>` is optional -- seeds the Problem Statement section if provided

2. **Generate the directory name:**
   - Always prepend today's date as `YYYYMMDD-` prefix (e.g., `20260228-agent-memory-system`)

3. **Create the project directory:**
   ```bash
   mkdir -p docs/research/<dir-name>/02-research
   ```
   - Also create the `02-research/` subdirectory for deep-dive reports

4. **Create `01-purpose.md`** with this scaffold:

   ```markdown
   # <Topic Display Name> — Research Purpose

   > **Project:** `<dir-name>`
   > **Created:** <YYYY-MM-DD>
   > **Status:** Drafting

   ---

   ## Problem Statement

   <seed from --description if provided, otherwise: "_What problem are we trying to solve? What gap exists?_">

   ## Goals

   _Label each goal G1, G2, etc. for traceability through scout and dive phases._

   - **G1:** ...
   - **G2:** ...

   ## Scope

   ### In Scope
   - ...

   ### Out of Scope
   - ...

   ## Design Principles

   _Constraints and philosophies that should guide the research._

   - ...

   ## Success Criteria

   _How do we know the research answered what we needed?_

   - [ ] ...

   ## Open Questions

   - ...
   ```

5. **Start the riffing session:**
   - Tell the user: "Project scaffolded at `docs/research/<dir-name>/`. Let's build the purpose doc together."
   - Ask the user to describe what they're researching and what questions they want answered
   - As the user provides input, collaboratively edit `01-purpose.md` — fill in goals, scope, principles, success criteria
   - The main conversation IS the riffing session — do NOT fork an agent
   - Continue iterating until the user signals they're satisfied

6. **When the user says the purpose doc is done:**
   - Update the Status metadata from `Drafting` to `Ready`
   - Confirm the final state of the purpose doc
   - Suggest next step: `/research-run <topic>` to kick off the scout → dive → synthesis swarms

## Key Design Decisions

- **No agent fork.** The purpose doc is collaborative, not auto-generated. The user and Claude iterate together in the main conversation.
- **Goals use G-labels.** Scouts and divers reference these labels for traceability (e.g., "Relevance: high to G1, G3").
- **02-research/ created early.** Deep-dive agents will write their reports here — creating it during scaffold avoids race conditions when parallel agents start.

## Examples

```
# Basic usage
User: /research-new agent-memory-system
Claude: Project scaffolded at docs/research/20260228-agent-memory-system/.
        Created 01-purpose.md with starter sections.

        Let's riff. Describe what you're researching and what questions
        you want answered. We'll build the purpose doc together.

# With description seed
User: /research-new llm-routing --description "How to route requests across multiple LLM providers for cost and quality optimization"
Claude: Project scaffolded at docs/research/20260228-llm-routing/.
        Seeded the Problem Statement with your description.

        Let's build out the goals and scope. What specific questions
        do you want this research to answer?

# After riffing is complete
User: Looks good, I'm happy with the purpose doc.
Claude: Updated status to Ready. Purpose doc finalized at
        docs/research/20260228-agent-memory-system/01-purpose.md

        When you're ready to unleash the swarms:
          /research-run agent-memory-system
```

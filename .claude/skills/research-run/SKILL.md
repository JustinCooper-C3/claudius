---
name: research-run
description: Run all research phases (scout, dive, synthesize) for a research project
arguments: topic - the topic name, e.g. agent-memory-system
user_invocable: true
---

# /research-run <topic>

Read the finished purpose doc and orchestrate all three swarm phases automatically: scout → deep dive → synthesize. The user fires this command and monitors progress.

## Instructions

When the user runs `/research-run <topic>`:

1. **Resolve the research project path:**
   ```bash
   bash .claude/scripts/resolve-research.sh <topic>
   ```
   - If exit code 0: use the returned path
   - If exit code 1: error -- no project found. Suggest `/research-new <topic>` first.
   - If exit code 2: multiple matches found -- show them and ask the user to disambiguate

2. **Read and validate `01-purpose.md`:**
   - Read `<resolved-path>/01-purpose.md`
   - Verify Status is `Ready` (warn if still `Drafting` -- ask user to confirm before proceeding)
   - Extract: all goals (G1, G2, ...), scope, design principles, success criteria, open questions
   - These become the inputs for every agent in every phase

3. **Phase 1 — Scout Swarm:**

   a. **Plan the scout domains.** Analyze the purpose doc and identify 4-8 search domains. Each domain is a distinct area of the research space to explore. Examples: "Academic papers", "Production systems", "Open-source frameworks", "Industry best practices". Name each domain and write a 1-2 sentence description of what the scout should search for.

   b. **Create `02-scout-index.md`** with a header and status key:
      ```markdown
      # <Topic> — Phase 2: Scout Index

      > Research Project: `<dir-name>`
      > Phase: 2 — Scout Research
      > Date: <YYYY-MM-DD>
      > Status: Scouting in progress

      ---

      ## Index

      Scouts catalog findings here. Deep-dive agents claim entries by changing status to `claimed`.

      **Status key:** `unclaimed` | `claimed` | `completed` | `skip`

      ---
      ```

   c. **Launch all scout agents in parallel** using the Agent tool with `subagent_type: "general-purpose"`. Each scout agent receives:
      - The agent protocol from `.claude/agents/research-scout.md`
      - Its assigned domain name and description
      - The full list of goals from the purpose doc
      - The path to `02-scout-index.md` for appending findings
      - Instructions to aim for 5-10 findings per domain

   d. **Wait for all scouts to complete.**

   e. **Report scout summary to user:**
      - Total findings count
      - Findings per domain
      - Count of "worth deep dive: yes" entries
      - Any domains that returned sparse results

4. **Phase 2 — Deep Dive Swarm:**

   a. **Read `02-scout-index.md`** and extract all findings marked "worth deep dive: yes"

   b. **Cluster findings into 3-6 logical topic groups.** Group related findings that should be analyzed together. Name each cluster and list the findings it contains.

   c. **Ensure `02-research/` directory exists:**
      ```bash
      mkdir -p <resolved-path>/02-research
      ```

   d. **Launch deep-dive agents in parallel** using the Agent tool with `subagent_type: "general-purpose"`. Each diver agent receives:
      - The agent protocol from `.claude/agents/research-diver.md`
      - Its assigned topic cluster name and the list of findings (with URLs) to investigate
      - The full list of goals from the purpose doc
      - The output file path: `<resolved-path>/02-research/<cluster-slug>.md`

   e. **Wait for all divers to complete.**

   f. **Report dive summary to user:**
      - Reports completed per cluster
      - Key themes emerging across clusters
      - Any sources that were inaccessible

5. **Phase 3 — Synthesis:**

   a. **Collect all deep-dive report paths:**
      ```bash
      ls <resolved-path>/02-research/*.md
      ```

   b. **Launch a single synthesis agent** using the Agent tool with `subagent_type: "general-purpose"`. The synthesizer receives:
      - The agent protocol from `.claude/agents/research-synthesizer.md`
      - The path to `01-purpose.md`
      - The list of all deep-dive report paths
      - The output path: `<resolved-path>/02-synthesis.md`

   c. **Wait for synthesis to complete.**

   d. **Report final summary to user:**
      - Synthesis document location
      - Key recommendations (top 3-5)
      - Open decisions that need human input
      - Suggest the user read `02-synthesis.md` for the full picture

6. **Update `01-purpose.md` status** to `Research Complete`.

## Key Design Decisions

- **This is the orchestrator.** It reads, plans, launches, waits, reports. All actual research happens in the forked agents.
- **All three phases run in one command.** The user fires `/research-run` and monitors. No manual phase transitions.
- **Scout findings drive dive planning.** The orchestrator reads scout output and makes clustering decisions — this is where research direction gets shaped.
- **Parallel within phases, sequential across phases.** Scouts run in parallel, then divers run in parallel, then one synthesizer. Each phase depends on the previous.

## Examples

```
User: /research-run agent-memory-system
Claude: Resolving research project...
        Found: docs/research/20260228-agent-memory-system/
        Purpose doc status: Ready

        Phase 1 — Scout Swarm
        Identified 6 search domains:
          A: MemGPT / Letta (tiered memory architectures)
          B: LangChain / LlamaIndex (framework memory primitives)
          C: Academic papers (memory taxonomies and benchmarks)
          D: Production systems (shipping agent memory today)
          E: Authority / trust (multi-agent conflict resolution)
          F: Memory distillation (summarization and decay)

        Launching 6 scout agents in parallel...

        [... scouts complete ...]

        Scout Summary:
          Total findings: 47
          Worth deep dive: 28
          Domain breakdown: A(9), B(9), C(9), D(9), E(7), F(9)

        Phase 2 — Deep Dive Swarm
        Clustered 28 findings into 5 topic groups:
          1. tiered-architecture (7 findings)
          2. lifecycle-management (6 findings)
          3. retrieval-patterns (5 findings)
          4. authority-models (5 findings)
          5. distillation-strategies (5 findings)

        Launching 5 deep-dive agents in parallel...

        [... divers complete ...]

        Dive Summary:
          5/5 reports completed
          Key themes: tiered memory is consensus, authority is unsolved,
                      pairwise ops beat re-summarization

        Phase 3 — Synthesis
        Launching synthesis agent...

        [... synthesis complete ...]

        Research Complete!
        Synthesis: docs/research/20260228-agent-memory-system/02-synthesis.md
        Top recommendations:
          1. Three-tier memory (Core + Working + Archive)
          2. Pairwise CRUD operations over re-summarization
          3. Structural authority hierarchy (rules > human > agent)

        Read 02-synthesis.md for the full picture.
```

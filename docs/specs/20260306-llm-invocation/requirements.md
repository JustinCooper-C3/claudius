# Feature: LLM Invocation Layer

## Overview

Implement the LLM invocation layer that enables Claudius to send prompts to Claude and receive responses. This is the first "real" feature — the bridge between the Rust orchestration layer and Claude's intelligence. The implementation ports the proven AgentSdkRunner subprocess pattern from a sibling project, authenticating via Claude Max OAuth for $0/call development.

## Glossary

| Term | Definition |
|------|------------|
| Agent SDK | `@anthropic-ai/claude-agent-sdk` -- Anthropic's TypeScript SDK for programmatic Claude Code access |
| Max OAuth | Claude Max subscription's OAuth token stored at `~/.claude/.credentials.json` |
| TAOR | Think-Act-Observe-Repeat -- the agent loop cycle |
| Subprocess runner | Pattern where the Rust app spawns a Bun child process to call the Agent SDK |

## User Stories

### US-001: Send a prompt and receive a response
**As a** developer using Claudius,
**I want** to type a prompt in the UI and receive a streamed response from Claude,
**So that** I can verify the LLM integration works end-to-end.

**Acceptance Criteria:**
- [ ] R-001.1: A Tauri command `invoke_prompt` accepts a prompt string and model name, returns the response text
- [ ] R-001.2: The invocation uses the Claude Agent SDK via a Bun subprocess
- [ ] R-001.3: Authentication uses the Max OAuth token from `~/.claude/.credentials.json` automatically
- [ ] R-001.4: The response includes token usage metrics (input, output, cache read, cache creation)
- [ ] R-001.5: The subprocess is isolated -- Agent SDK's stdio hijacking does not affect Tauri's IPC
- [ ] R-001.6: The `CLAUDECODE` env var is deleted before spawning to prevent Claude Code context injection

### US-002: Agent worker subprocess
**As a** developer working on Claudius,
**I want** the agent worker script to be a standalone Bun script that calls the Agent SDK,
**So that** the subprocess pattern is clean and testable independently.

**Acceptance Criteria:**
- [ ] R-002.1: An `agent-worker.mjs` script exists that receives params via a temp file path (argv[2])
- [ ] R-002.2: The worker calls `query()` from `@anthropic-ai/claude-agent-sdk` with the provided prompt and model
- [ ] R-002.3: The worker outputs results via a `__AGENT_RESULT__` marker on stdout
- [ ] R-002.4: Errors are output via a `__AGENT_ERROR__` marker on stdout
- [ ] R-002.5: The worker supports configurable model selection (haiku, sonnet, opus aliases)
- [ ] R-002.6: The worker handles the Agent SDK's async iteration over conversation messages

### US-003: UI integration
**As a** developer using Claudius,
**I want** the skeleton UI to have a prompt input that sends to Claude and displays the response,
**So that** I can visually verify the integration works.

**Acceptance Criteria:**
- [ ] R-003.1: The App.vue has a prompt input area and a send button
- [ ] R-003.2: Clicking send invokes the `invoke_prompt` Tauri command via the IPC layer
- [ ] R-003.3: The response text is displayed in the UI
- [ ] R-003.4: Token usage metrics are displayed (input tokens, output tokens, cache stats)
- [ ] R-003.5: Error states are handled and displayed (auth failure, timeout, subprocess crash)
- [ ] R-003.6: A loading indicator shows while the prompt is being processed

## Out of Scope

- Streaming responses (full response returned at once for POC; streaming comes later)
- Multi-turn conversation (single prompt/response for now)
- Tool use / MCP integration (no tools in this spec)
- Session persistence (no conversation history saved)
- Model routing logic (hardcoded model selection, ModelRouter trait impl comes later)
- Overflow runner (API key fallback -- ADR-008 documents this, implemented later)

## Dependencies

- Skeleton fixes complete (workspace split, app runs)
- ADR-008 (LLM execution architecture) accepted
- Bun installed on dev machine
- `@anthropic-ai/claude-agent-sdk` npm package available
- Valid Max OAuth token at `~/.claude/.credentials.json`

## Architecture References

| Document | Location | Relevance |
|----------|----------|-----------|
| ADR-008 | `docs/adr/008-llm-execution-architecture.md` | LLM execution decision |
| Sibling AgentSdkRunner | `D:\projects\sibling-project\libs\llm-runner\src\agent-sdk-runner.ts` | Source pattern to port |
| Sibling agent-worker | `D:\projects\sibling-project\libs\llm-runner\src\agent-worker.mjs` | Worker script reference |
| Architecture | `docs/architecture.md` | Subsystem map, data flow |
| IPC patterns | `docs/patterns/ipc-command.rs`, `docs/patterns/ipc-wrapper.ts` | Command/wrapper conventions |

## Open Questions

None -- ADR-008 resolved all architectural questions. The Box provides a proven implementation to port.

## Review

Founder review completed. 1 finding applied (F-001: bun path resolution). 1 advisory noted (sync subprocess is tech debt).

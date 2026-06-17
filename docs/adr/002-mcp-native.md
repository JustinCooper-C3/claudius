# ADR-002: MCP as Universal Tool Integration

**Status:** Accepted
**Date:** 2026-03-06

## Context

Coding agents need tool extensibility -- file operations, git commands, linters, test runners, external APIs. The traditional approach is a custom plugin/tool API per agent. MCP (Model Context Protocol) has emerged as a universal standard with 97M+ monthly SDK downloads, adopted by Cursor, Cline, Continue.dev, Goose, Claude Code, and GitHub Agentic Workflows. It is now under Linux Foundation governance.

## Decision

Claudius treats MCP as **the** tool integration protocol. All tool interactions flow through MCP interfaces:

- `McpClient` consumes external MCP servers (third-party tools)
- `McpServer` exposes Claudius capabilities to external agents
- `ToolRegistry` unifies local and remote tools behind a single lookup
- `ProtocolAdapter` abstracts protocol versioning

Local tools are registered as local MCP handlers. No separate "native tool" API exists.

## Consequences

**Positive:**
- Instant access to the entire MCP tool ecosystem without per-tool integration
- Claudius tools are automatically consumable by any MCP-compatible agent
- Protocol evolution is isolated behind `ProtocolAdapter` -- swapping transport or version is a single-trait change
- A2A (agent-to-agent) protocol shares the same infrastructure foundation

**Negative:**
- MCP adds serialization overhead for local tool calls (JSON-RPC)
- Protocol is still evolving -- breaking changes possible
- Not all tools expose MCP interfaces yet

**Mitigations:**
- Local tool dispatch can short-circuit serialization when both sides are in-process
- `ProtocolAdapter` trait with `supported_versions()` handles protocol evolution
- The 97M+ monthly downloads indicate MCP has crossed the adoption threshold -- it is not going away

## References

- Research synthesis, Pattern C: "MCP Is the TCP/IP of Agent Communication"
- Research synthesis, G2: "MCP compliance is non-negotiable for any new entrant"
- Trait definitions: `src-tauri/src/core/mcp/`

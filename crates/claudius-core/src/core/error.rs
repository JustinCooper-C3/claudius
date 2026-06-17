//! App-boundary error types for Claudius.
//!
//! `ClaudiusError` exists only for top-level app boundaries (main.rs, startup,
//! shutdown). Commands convert directly from domain errors via
//! `From<XError> for CommandError` — they do NOT go through `ClaudiusError`.
//!
//! Each subsystem defines its own error enum in `core/<domain>/error.rs`.
//! `ClaudiusError` wraps those via `#[error(transparent)]` + `#[from]` only
//! for errors that surface at startup/shutdown paths.

use thiserror::Error;

/// Error severity for cross-cutting classification.
///
/// Every domain error enum should implement a `severity()` method returning
/// this enum, enabling generic retry/abort/escalate logic at system boundaries.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ErrorSeverity {
    /// Can be retried or recovered from.
    Recoverable,
    /// Cannot be recovered; operation must be aborted.
    Fatal,
    /// Transient failure (network, rate limit) — retry with backoff.
    Transient,
}

/// Top-level error for app boundaries only (main.rs, startup, shutdown).
///
/// Commands convert directly from domain errors via `From<XError> for CommandError`.
/// This enum is NOT used in command handlers — it exists solely for the app
/// lifecycle paths where multiple subsystem errors can surface.
///
#[derive(Debug, Error)]
pub enum ClaudiusError {
    /// Agent loop error (TAOR cycle failure, tool dispatch, circuit breaker).
    #[error(transparent)]
    AgentLoop(#[from] crate::core::agent_loop::error::AgentLoopError),

    /// Session management error (persistence, recovery, checkpointing).
    #[error(transparent)]
    Session(#[from] crate::core::session::error::SessionError),

    /// Workflow engine error (DAG execution, gates, templates).
    #[error(transparent)]
    Workflow(#[from] crate::core::workflow::error::WorkflowError),

    /// Memory subsystem error (storage, queries, contradictions, compaction).
    #[error(transparent)]
    Memory(#[from] crate::core::memory::error::MemoryError),

    /// MCP integration error (connections, tool invocation, protocol).
    #[error(transparent)]
    Mcp(#[from] crate::core::mcp::error::McpError),

    /// Configuration error (file IO, TOML parsing).
    #[error(transparent)]
    Config(#[from] crate::core::config::error::ConfigError),

    /// Browser error (project/session discovery and reading).
    #[error(transparent)]
    Browser(#[from] crate::core::browser::error::BrowserError),
}

/// Convenience alias for app-boundary results.
pub type ClaudiusResult<T> = std::result::Result<T, ClaudiusError>;

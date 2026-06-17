//! Error types for the agent loop subsystem.
//!
//! `AgentLoopError` covers all failure modes of the TAOR cycle:
//! model call failures, tool dispatch failures, circuit breaker trips,
//! turn limits, user aborts, and serialization errors.
//!
//! `ToolError` covers tool-specific failures: not found, execution failed,
//! timeout, and invalid input.
//!
//! Each error has a `severity()` method returning `ErrorSeverity` for
//! generic retry/abort/escalate logic at system boundaries.

use thiserror::Error;

use crate::core::error::ErrorSeverity;
use crate::core::hooks::HookError;

/// Errors produced by the agent loop during TAOR cycle execution.
///
/// Variants map to three behavioral categories:
/// - **Terminal** (`Fatal`): stop the loop, report to session manager
/// - **Retryable** (`Transient`): retry with backoff within the loop
/// - **Recoverable**: continue the loop, log the error
#[derive(Debug, Error)]
pub enum AgentLoopError {
    /// Model API call failed (network, rate limit, auth, etc.).
    #[error("model call failed: {message}")]
    ModelCallFailed {
        message: String,
        #[source]
        source: Option<Box<dyn std::error::Error + Send + Sync>>,
    },

    /// Tool dispatch failed. Wraps `ToolError` via `#[from]`.
    #[error(transparent)]
    ToolDispatchFailed(#[from] ToolError),

    /// Too many consecutive errors or unsafe operations detected.
    #[error("circuit breaker tripped: {reason}")]
    CircuitBreakerTripped { reason: String },

    /// The loop hit its configured turn limit without completing.
    #[error("max turns reached: {max_turns}")]
    MaxTurnsReached { max_turns: u32 },

    /// The user explicitly cancelled the loop.
    #[error("user aborted")]
    UserAborted,

    /// A hook failed during execution. Wraps `HookError` via `#[from]`.
    #[error(transparent)]
    HookFailed(#[from] HookError),

    /// Serialization/deserialization failure (message format, JSON, etc.).
    #[error("serialization error: {0}")]
    Serialization(String),
}

impl AgentLoopError {
    /// Classify the error severity for retry/abort/escalate decisions.
    pub fn severity(&self) -> ErrorSeverity {
        match self {
            Self::ModelCallFailed { .. } => ErrorSeverity::Transient,
            Self::ToolDispatchFailed(_) => ErrorSeverity::Recoverable,
            Self::HookFailed(_) => ErrorSeverity::Recoverable,
            Self::CircuitBreakerTripped { .. } => ErrorSeverity::Fatal,
            Self::MaxTurnsReached { .. } => ErrorSeverity::Fatal,
            Self::UserAborted => ErrorSeverity::Fatal,
            Self::Serialization(_) => ErrorSeverity::Fatal,
        }
    }

    /// Should this error terminate the loop?
    pub fn is_terminal(&self) -> bool {
        matches!(self.severity(), ErrorSeverity::Fatal)
    }

    /// Should this error trigger a retry?
    pub fn is_retryable(&self) -> bool {
        matches!(self.severity(), ErrorSeverity::Transient)
    }
}

/// Module-level result alias for agent loop operations.
pub type Result<T> = std::result::Result<T, AgentLoopError>;

/// Errors specific to tool execution.
///
/// Produced by `ToolDispatcher::dispatch()` and wrapped into
/// `AgentLoopError::ToolDispatchFailed` via `#[from]`.
#[derive(Debug, Error)]
pub enum ToolError {
    /// The requested tool does not exist in any registry.
    #[error("tool not found: {name}")]
    NotFound { name: String },

    /// The tool executed but returned an error.
    #[error("tool execution failed: {name}: {message}")]
    ExecutionFailed { name: String, message: String },

    /// The tool did not respond within the allowed time.
    #[error("tool timed out: {name} after {timeout_ms}ms")]
    Timeout { name: String, timeout_ms: u64 },

    /// The input provided to the tool was invalid (schema mismatch, etc.).
    #[error("invalid tool input: {name}: {message}")]
    InvalidInput { name: String, message: String },
}

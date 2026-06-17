//! Error types for the workflow engine subsystem.
//!
//! `WorkflowError` covers all failure modes of workflow DAG execution:
//! missing workflows/nodes, node execution failures, gate blocks,
//! dependency violations, graph validation, and template operations.
//!
//! Each error has a `severity()` method returning `ErrorSeverity` for
//! generic retry/abort/escalate logic at system boundaries.

use thiserror::Error;

use crate::core::error::ErrorSeverity;

/// Errors produced by workflow engine operations.
///
/// Variants map to behavioral categories:
/// - **Fatal**: workflow cannot continue, requires human intervention
/// - **Recoverable**: operation can be retried or an alternative exists
/// - **Transient**: temporary failure, retry with backoff
#[derive(Debug, Error)]
pub enum WorkflowError {
    /// The requested workflow does not exist.
    #[error("workflow not found: {id}")]
    NotFound { id: String },

    /// A node does not exist within the specified workflow.
    #[error("node not found: {node_id} in workflow {workflow_id}")]
    NodeNotFound {
        workflow_id: String,
        node_id: String,
    },

    /// A node's execution failed (agent error, timeout, etc.).
    #[error("node execution failed: {node_id}: {message}")]
    NodeExecutionFailed { node_id: String, message: String },

    /// A gate evaluation resulted in a block verdict.
    #[error("gate blocked: {node_id}: {reason}")]
    GateBlocked { node_id: String, reason: String },

    /// A node's upstream dependency has not been satisfied.
    #[error("dependency not met: {node_id} requires {dependency_id}")]
    DependencyNotMet {
        node_id: String,
        dependency_id: String,
    },

    /// The workflow graph is structurally invalid (cycles, disconnected nodes, etc.).
    #[error("invalid workflow graph: {message}")]
    InvalidGraph { message: String },

    /// Operation attempted on a paused workflow that requires it to be running.
    #[error("workflow is paused")]
    WorkflowPaused,

    /// The requested template does not exist.
    #[error("template not found: {template_id}")]
    TemplateNotFound { template_id: String },
}

impl WorkflowError {
    /// Classify the error severity for cross-cutting retry/abort logic.
    pub fn severity(&self) -> ErrorSeverity {
        match self {
            Self::NotFound { .. } => ErrorSeverity::Fatal,
            Self::NodeNotFound { .. } => ErrorSeverity::Fatal,
            Self::NodeExecutionFailed { .. } => ErrorSeverity::Recoverable,
            Self::GateBlocked { .. } => ErrorSeverity::Recoverable,
            Self::DependencyNotMet { .. } => ErrorSeverity::Recoverable,
            Self::InvalidGraph { .. } => ErrorSeverity::Fatal,
            Self::WorkflowPaused => ErrorSeverity::Recoverable,
            Self::TemplateNotFound { .. } => ErrorSeverity::Fatal,
        }
    }
}

/// Module-level result alias for workflow operations.
pub type Result<T> = std::result::Result<T, WorkflowError>;

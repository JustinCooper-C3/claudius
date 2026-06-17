//! Workflow engine subsystem.
//!
//! Provides graph-based DAG execution with typed gates, artifacts,
//! pause/resume/rewind semantics, and reusable templates.
//!
//! # Public API
//!
//! - [`WorkflowEngine`] — trait for workflow DAG orchestration
//! - [`Workflow`] — full workflow state with nodes, edges, and decision log
//! - [`WorkflowNode`] — a node in the workflow DAG
//! - [`WorkflowEdge`] — an edge connecting two nodes
//! - [`WorkflowTemplate`] — reusable workflow pattern
//! - [`NodeStatus`] — execution status of a node
//! - [`NodeType`] — the kind of work a node performs
//! - [`GateType`] — gate semantics (auto, review, manual)
//! - [`GateVerdict`] — result of a gate evaluation
//! - [`EdgeCondition`] — conditional branching on edges
//! - [`Artifact`] — typed artifact produced by a node
//! - [`ArtifactType`] — kind of artifact
//! - [`DecisionLogEntry`] — audit trail entry for gate decisions
//! - [`WorkflowError`] — domain error enum

pub mod error;
pub mod traits;

pub use error::{Result, WorkflowError};
pub use traits::{
    Artifact, ArtifactType, DecisionLogEntry, EdgeCondition, GateType, GateVerdict, NodeStatus,
    NodeType, Workflow, WorkflowEdge, WorkflowEngine, WorkflowNode, WorkflowTemplate,
};

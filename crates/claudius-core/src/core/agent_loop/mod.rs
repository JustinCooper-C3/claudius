//! Agent loop module: TAOR cycle orchestration, message types, and tool dispatch.
//!
//! This module defines the contracts for the Think-Act-Observe-Repeat cycle
//! that drives all agent interactions. The `AgentLoop` trait is the thin
//! orchestrator; intelligence lives in hooks, model selection, and tool dispatch.
//!
//! # Public API
//!
//! - **Traits:** `AgentLoop`, `ToolDispatcher`
//! - **Message types:** `Message`, `MessageRole`, `MessageContent`, `ContentBlock`,
//!   `ContentBlockKind`, `ToolUseRequest`, `ToolResultContent`, `MessageMetadata`
//! - **Result types:** `ThinkResult`, `StopReason`, `TokenUsage`, `ActResult`,
//!   `SideEffect`, `ObserveResult`, `ContextUpdate`
//! - **Control types:** `ContinueDecision`, `ContinueReason`, `AgentLoopConfig`,
//!   `AgentLoopOutcome`
//! - **Tool types:** `ToolDefinition`, `ToolSource`
//! - **Errors:** `AgentLoopError`, `ToolError`

pub mod error;
pub mod traits;

// Re-export all public types for barrel import.
pub use error::{AgentLoopError, ToolError};
pub use traits::{
    ActResult, AgentLoop, AgentLoopConfig, AgentLoopOutcome, ContentBlock, ContentBlockKind,
    ContextUpdate, ContinueDecision, ContinueReason, Message, MessageContent, MessageMetadata,
    MessageRole, ObserveResult, SideEffect, StopReason, ThinkResult, TokenUsage, ToolDefinition,
    ToolDispatcher, ToolResultContent, ToolSource, ToolUseRequest,
};

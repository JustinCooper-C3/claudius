//! MCP server traits for exposing Claudius capabilities to other agents.
//!
//! `McpToolHandler` represents a single tool implementation. `McpServer`
//! manages the server lifecycle and tool registration.
//!
//! # Async/sync rationale
//!
//! - `start`, `stop`: **async** -- binds/releases a network port.
//! - `register_handler`, `expose_tools`: **sync** -- in-memory registration
//!   and lookup, no I/O involved.
//!
//! # Send + Sync
//!
//! Both traits require `Send + Sync` for use as `Arc<dyn Trait>` across
//! async task boundaries in Tokio.

use super::error::McpError;
use super::types::McpToolInfo;

/// Handler for a single MCP tool exposed by the server.
///
/// Each tool has its own handler instance. The handler receives JSON input
/// and returns JSON output, matching MCP's JSON-RPC tool invocation model.
#[async_trait::async_trait]
pub trait McpToolHandler: Send + Sync {
    /// Execute the tool with the given input.
    ///
    /// # Cancellation
    ///
    /// Implementations should be cancellation-safe. If the future is dropped,
    /// any side effects should be cleaned up or idempotent.
    async fn handle(&self, input: serde_json::Value) -> Result<serde_json::Value, McpError>;
}

/// MCP server for exposing Claudius capabilities to external agents.
///
/// Manages the server lifecycle (start/stop) and the set of tools available
/// for invocation by connected clients.
#[async_trait::async_trait]
pub trait McpServer: Send + Sync {
    /// Start the MCP server, listening for connections on the given port.
    ///
    /// # Cancellation
    ///
    /// Cancelling should stop the bind attempt. If the server was partially
    /// started, it should be cleaned up (port released).
    async fn start(&self, port: u16) -> Result<(), McpError>;

    /// Register a tool handler with the server.
    ///
    /// This is a sync operation -- it only updates the in-memory handler map.
    fn register_handler(
        &self,
        name: &str,
        description: &str,
        input_schema: serde_json::Value,
        handler: Box<dyn McpToolHandler>,
    );

    /// List tools currently exposed by this server.
    ///
    /// Returns metadata for all registered tools. Sync because it reads
    /// from the in-memory registry.
    fn expose_tools(&self) -> Vec<McpToolInfo>;

    /// Stop the MCP server and release all resources.
    ///
    /// # Cancellation
    ///
    /// Best-effort cleanup. Dropping the future should still release the
    /// listening port (e.g., via a `Drop` guard on the listener).
    async fn stop(&self) -> Result<(), McpError>;
}

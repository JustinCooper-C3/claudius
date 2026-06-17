//! Tool registry trait for aggregating local and MCP-sourced tools.
//!
//! The `ToolRegistry` provides a unified view of all available tools,
//! combining locally registered tools with those discovered from connected
//! MCP servers.
//!
//! # Async/sync rationale
//!
//! - `refresh`: **async** -- may discover tools from MCP servers (network I/O).
//! - `register_local`, `get_tool`, `list_all`: **sync** -- operate on the
//!   cached in-memory registry.
//!
//! # Send + Sync
//!
//! Required for use as `Arc<dyn ToolRegistry>` across async task boundaries
//! in Tokio.

use super::error::McpError;
use super::server::McpToolHandler;
use crate::core::agent_loop::ToolDefinition;

/// Aggregates tools from local registration and MCP client discovery.
///
/// The `ToolDispatcher` in the agent loop delegates to the `ToolRegistry`
/// to find tool definitions and handlers. Local tools are registered
/// directly; MCP tools are discovered via `refresh()`.
#[async_trait::async_trait]
pub trait ToolRegistry: Send + Sync {
    /// Register a locally implemented tool.
    ///
    /// Sync operation -- updates the in-memory tool map.
    fn register_local(&self, definition: ToolDefinition, handler: Box<dyn McpToolHandler>);

    /// Refresh tools from all connected MCP servers.
    ///
    /// Queries each connected MCP server for its current tool list and
    /// updates the registry cache.
    ///
    /// # Cancellation
    ///
    /// Safe to cancel. Partial refresh results are discarded; the cached
    /// tool list remains at its previous state.
    async fn refresh(&self) -> Result<(), McpError>;

    /// Get a tool definition by name (local or MCP).
    ///
    /// Returns `None` if no tool with the given name is registered.
    /// Sync because it reads from the cached registry.
    fn get_tool(&self, name: &str) -> Option<ToolDefinition>;

    /// List all available tool definitions (local and MCP).
    ///
    /// Sync because it reads from the cached registry.
    fn list_all(&self) -> Vec<ToolDefinition>;
}

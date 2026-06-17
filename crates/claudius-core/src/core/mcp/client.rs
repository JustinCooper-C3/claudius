//! MCP client trait for consuming external tool servers.
//!
//! The `McpClient` connects to remote MCP servers, discovers their tools,
//! and invokes them on behalf of the agent loop's `ToolDispatcher`.
//!
//! # Async rationale
//!
//! All methods are async -- every operation involves network I/O to MCP servers.
//!
//! # Send + Sync
//!
//! Required for use as `Arc<dyn McpClient>` across async task boundaries in
//! Tokio. Implementations must be safe to call from any Tokio task.

use super::error::McpError;
use super::types::{McpCapabilities, McpToolInfo};

/// Client for consuming tools from external MCP servers.
///
/// Implementations manage connection lifecycle and tool invocation for one
/// or more MCP servers. The `ToolRegistry` aggregates results from the
/// client alongside locally registered tools.
#[async_trait::async_trait]
pub trait McpClient: Send + Sync {
    /// Connect to an MCP server at the given URI.
    ///
    /// Returns the server's advertised capabilities on success.
    ///
    /// # Cancellation
    ///
    /// Safe to cancel. A dropped future should leave the client in a
    /// `Disconnected` state for the target server.
    async fn connect(&self, server_uri: &str) -> Result<McpCapabilities, McpError>;

    /// Discover tools available on a connected server.
    ///
    /// # Cancellation
    ///
    /// Safe to cancel. Partial results are discarded; the cached tool list
    /// remains unchanged.
    async fn discover_tools(&self, server_uri: &str) -> Result<Vec<McpToolInfo>, McpError>;

    /// Invoke a tool on an MCP server.
    ///
    /// # Cancellation
    ///
    /// Cancelling a tool invocation is best-effort. The remote server may
    /// still complete execution; the result is simply discarded.
    async fn invoke_tool(
        &self,
        server_uri: &str,
        tool_name: &str,
        input: serde_json::Value,
    ) -> Result<serde_json::Value, McpError>;

    /// Disconnect from an MCP server.
    ///
    /// # Cancellation
    ///
    /// Safe to cancel. Connection resources should be cleaned up even if
    /// the future is dropped (e.g., via a `Drop` guard on the connection).
    async fn disconnect(&self, server_uri: &str) -> Result<(), McpError>;
}

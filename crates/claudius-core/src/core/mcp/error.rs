//! Error types for the MCP integration layer.
//!
//! `McpError` covers MCP client/server failures: connection issues, tool
//! invocation errors, protocol negotiation, timeouts, and tool-not-found.
//!
//! `McpError` is added to `ClaudiusError` because MCP server lifecycle
//! (start/stop) can surface at app startup/shutdown boundaries.

use thiserror::Error;

/// Errors that can occur during MCP operations.
#[derive(Debug, Error)]
pub enum McpError {
    /// Connection to an MCP server failed.
    #[error("connection failed: {server_uri}: {message}")]
    ConnectionFailed { server_uri: String, message: String },

    /// A tool invocation timed out.
    #[error("tool invocation timed out: {tool_name} on {server_uri}")]
    Timeout {
        server_uri: String,
        tool_name: String,
    },

    /// The requested tool was not found.
    #[error("tool not found: {tool_name}")]
    NotFound { tool_name: String },

    /// Tool execution failed on the remote server.
    #[error("tool execution failed: {tool_name}: {message}")]
    ExecutionFailed { tool_name: String, message: String },

    /// Protocol negotiation or message exchange error.
    #[error("protocol error: {message}")]
    ProtocolError { message: String },

    /// Attempted operation on a disconnected server.
    #[error("server disconnected: {server_uri}")]
    Disconnected { server_uri: String },
}

/// Module-level result alias for MCP operations.
pub type Result<T> = std::result::Result<T, McpError>;

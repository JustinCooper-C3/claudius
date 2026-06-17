//! Shared types for the MCP integration layer.
//!
//! These types are used across MCP client, server, registry, and protocol
//! adapter modules.

use serde::{Deserialize, Serialize};
use specta::Type;

/// Metadata describing a tool exposed by an MCP server.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct McpToolInfo {
    /// The tool's unique name within its server.
    pub name: String,
    /// Human-readable description of what the tool does.
    pub description: String,
    /// JSON Schema describing the tool's input parameters.
    pub input_schema: serde_json::Value,
}

/// Connection state of an MCP client to a remote server.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub enum McpConnectionState {
    /// Not connected to the server.
    Disconnected,
    /// Connection is being established.
    Connecting,
    /// Successfully connected and ready for tool invocation.
    Connected,
    /// Connection failed and awaiting retry.
    Error,
}

/// Capabilities advertised by an MCP server during connection.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct McpCapabilities {
    /// Whether the server exposes tools.
    pub tools: bool,
    /// Whether the server exposes resources.
    pub resources: bool,
    /// Whether the server exposes prompt templates.
    pub prompts: bool,
}

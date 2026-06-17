//! MCP integration layer.
//!
//! Provides client and server traits for the Model Context Protocol,
//! a unified tool registry, and a protocol adapter for version isolation.
//!
//! # Public API
//!
//! - [`McpClient`] — connect to / discover / invoke tools on MCP servers
//! - [`McpServer`] — expose Claudius capabilities as an MCP server
//! - [`McpToolHandler`] — handler for a single exposed tool
//! - [`ToolRegistry`] — aggregates local and MCP-sourced tools
//! - [`ProtocolAdapter`] — protocol version negotiation and framing
//! - [`McpToolInfo`], [`McpConnectionState`], [`McpCapabilities`] — shared types
//! - [`McpError`] — domain error enum

pub mod client;
pub mod error;
pub mod protocol;
pub mod registry;
pub mod server;
pub mod types;

// Re-export public API for barrel imports.
pub use client::McpClient;
pub use error::{McpError, Result};
pub use protocol::ProtocolAdapter;
pub use registry::ToolRegistry;
pub use server::{McpServer, McpToolHandler};
pub use types::{McpCapabilities, McpConnectionState, McpToolInfo};

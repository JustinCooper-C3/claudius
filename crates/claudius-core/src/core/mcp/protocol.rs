//! Protocol adapter trait for MCP version isolation.
//!
//! The `ProtocolAdapter` shields Claudius internals from MCP protocol version
//! changes and provides an extension point for future protocol support (e.g.,
//! Google A2A).
//!
//! # Async/sync rationale
//!
//! - `negotiate`, `send_request`: **async** -- network I/O for protocol
//!   handshake and JSON-RPC message exchange.
//! - `protocol_name`, `supported_versions`: **sync** -- return static
//!   metadata about the adapter.
//!
//! # Send + Sync
//!
//! Required for use as `Arc<dyn ProtocolAdapter>` across async task boundaries
//! in Tokio.

use super::error::McpError;

/// Protocol abstraction layer for MCP (and future protocol) communication.
///
/// Implementations handle version negotiation and message framing for a
/// specific protocol. The `McpClient` delegates low-level communication
/// to a `ProtocolAdapter`.
#[async_trait::async_trait]
pub trait ProtocolAdapter: Send + Sync {
    /// Negotiate protocol version with a server.
    ///
    /// Returns the negotiated version string on success.
    ///
    /// # Cancellation
    ///
    /// Safe to cancel. A dropped negotiation leaves the connection in an
    /// unnegotiated state; the caller should disconnect or retry.
    async fn negotiate(&self, server_uri: &str) -> Result<String, McpError>;

    /// Send a JSON-RPC request and receive a response.
    ///
    /// # Cancellation
    ///
    /// Cancelling discards the response. The remote server may still process
    /// the request; this is inherent to the JSON-RPC model.
    async fn send_request(
        &self,
        server_uri: &str,
        method: &str,
        params: serde_json::Value,
    ) -> Result<serde_json::Value, McpError>;

    /// Get the protocol name (e.g., "mcp", "a2a").
    fn protocol_name(&self) -> &str;

    /// Get the list of protocol versions this adapter supports.
    fn supported_versions(&self) -> Vec<String>;
}

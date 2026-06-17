//! Plugin system traits and types.
//!
//! Defines the contracts for plugin lifecycle management and extension
//! registration. Plugin isolation is deferred to Phase 4 — these traits
//! establish the API contract regardless of the isolation mechanism
//! (MCP-native, WASM, or process-level).
//!
//! # Plugin isolation contract
//!
//! Plugins operate under a strict isolation boundary:
//! - Plugins cannot access host internals directly. They interact only
//!   through the `Plugin` trait and the extension points they declare.
//! - Plugin failures must never crash the host. The `PluginHost`
//!   implementation wraps all plugin calls in error boundaries and
//!   emits `PluginEvent::Error` on failure.
//! - Each plugin declares its capabilities via `PluginManifest`.
//!   The host grants access only to declared extension points.
//!
//! # Error boundary
//!
//! `PluginError` is intentionally excluded from `ClaudiusError`. Plugin
//! errors are caught and contained by the `PluginHost` — they never
//! propagate to the application boundary. A plugin crash results in
//! deactivation and an error event, not a host crash.

use crate::core::plugin::error::PluginError;
use crate::core::workflow::NodeType;

/// Plugin manifest declaring capabilities and dependencies.
///
/// Every plugin provides a manifest describing what it offers and what
/// it requires. The host uses this to validate dependencies before
/// activation and to register extensions into the appropriate registries.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct PluginManifest {
    /// Human-readable plugin name (must be unique across registered plugins).
    pub name: String,
    /// Semantic version string (e.g. "1.2.3").
    pub version: String,
    /// Short description of what the plugin provides.
    pub description: String,
    /// Capabilities this plugin offers to the host.
    pub capabilities: Vec<PluginCapability>,
    /// Other plugins this plugin depends on.
    pub dependencies: Vec<PluginDependency>,
    /// Optional MCP server configuration for MCP-based distribution.
    pub mcp_config: Option<serde_json::Value>,
}

/// A capability that a plugin can provide to the host system.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub enum PluginCapability {
    /// Plugin provides additional tools.
    Tools(Vec<String>),
    /// Plugin provides custom personas.
    Personas(Vec<String>),
    /// Plugin provides custom workflow node types.
    WorkflowNodeTypes(Vec<NodeType>),
    /// Plugin provides custom edit output formats.
    EditFormats(Vec<String>),
    /// Plugin provides custom review agents.
    ReviewAgents(Vec<String>),
}

/// A dependency on another plugin.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct PluginDependency {
    /// Name of the required plugin.
    pub name: String,
    /// Semver version requirement string (e.g. ">=1.0.0, <2.0.0").
    pub version_req: String,
}

/// Plugin lifecycle trait.
///
/// Implementors provide activation/deactivation hooks and static metadata.
/// The host calls `activate()` after dependency validation and `deactivate()`
/// on shutdown or unregistration.
///
/// # Async rationale
/// - `activate`/`deactivate`: async — may initialize/release resources
///   (MCP connections, file handles, background tasks).
/// - `manifest`: sync — returns static metadata, no I/O.
///
/// # Cancellation
/// - `activate`: safe to cancel — partial initialization should be rolled
///   back by the implementation (or cleaned up on next `deactivate`).
/// - `deactivate`: should run to completion when possible. Implementations
///   must tolerate being called even if `activate` was never called or was
///   cancelled.
#[async_trait::async_trait]
pub trait Plugin: Send + Sync {
    /// Activate the plugin, initializing any resources it needs.
    async fn activate(&self) -> Result<(), PluginError>;

    /// Deactivate the plugin, releasing all resources.
    async fn deactivate(&self) -> Result<(), PluginError>;

    /// Get the plugin's static manifest.
    fn manifest(&self) -> &PluginManifest;
}

/// Extension type for querying registered extensions by category.
#[derive(Debug, Clone)]
pub enum ExtensionType {
    Tool,
    Persona,
    WorkflowNodeType,
    EditFormat,
    ReviewAgent,
}

/// Plugin host trait for managing plugin lifecycle and extensions.
///
/// The host is responsible for:
/// - Validating plugin dependencies before activation
/// - Maintaining the registry of active plugins and their extensions
/// - Enforcing the error boundary (plugin failures never crash the host)
/// - Emitting `PluginEvent` variants for lifecycle transitions
///
/// # Async rationale
/// - `register_plugin`/`unregister_plugin`: async — triggers plugin
///   activation/deactivation which may involve I/O.
/// - `list_plugins`/`get_extensions`: sync — reads cached state.
///
/// # Cancellation
/// - `register_plugin`: cancellation should leave the plugin unregistered
///   (not partially registered). Implementations should deactivate on failure.
/// - `unregister_plugin`: should run to completion when possible.
#[async_trait::async_trait]
pub trait PluginHost: Send + Sync {
    /// Register and activate a plugin.
    ///
    /// The host validates the manifest, checks dependencies, calls
    /// `plugin.activate()`, and registers all declared extensions.
    /// On failure, the plugin is not registered.
    async fn register_plugin(&self, plugin: Box<dyn Plugin>) -> Result<(), PluginError>;

    /// Unregister a plugin, deactivating it and removing all its extensions.
    async fn unregister_plugin(&self, plugin_name: &str) -> Result<(), PluginError>;

    /// List manifests of all currently registered plugins.
    fn list_plugins(&self) -> Vec<PluginManifest>;

    /// Get extension names of a specific type across all registered plugins.
    fn get_extensions(&self, ext_type: ExtensionType) -> Vec<String>;
}

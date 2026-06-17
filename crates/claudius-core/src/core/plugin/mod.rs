//! Plugin system contracts.
//!
//! Defines the [`Plugin`] lifecycle trait, [`PluginHost`] management trait,
//! [`PluginManifest`] metadata, and [`PluginCapability`] extension points.
//!
//! Plugin isolation is deferred to Phase 4. These traits establish the
//! contract regardless of the isolation mechanism chosen later.

pub mod error;
pub mod traits;

pub use error::{PluginError, Result};
pub use traits::{
    ExtensionType, Plugin, PluginCapability, PluginDependency, PluginHost, PluginManifest,
};

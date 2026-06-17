//! Template domain: reusable configuration blueprints.
//!
//! Templates are stored in `~/.claudius/templates.json` and contain CLAUDE.md
//! content, settings overrides, and MCP server configuration. Instantiating a
//! template creates a new Claude config directory seeded with the template's
//! content.

pub mod error;
pub mod traits;
pub mod types;

// Barrel re-exports
pub use error::{Result, TemplateError};
pub use traits::{TemplateInstantiator, TemplateStore};
pub use types::{InstantiationResult, TemplateRecord, TemplatesFile};

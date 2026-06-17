//! Template feature implementations.
//!
//! Contains concrete implementations of template traits defined in `core/template/`.
//!
//! - [`config_dir`] -- per-project config directory management (moved from provider)
//! - [`canned`] -- built-in template definitions
//! - [`json_store`] -- JSON file storage for custom templates
//! - [`instantiator`] -- config directory creation from templates

pub mod canned;
pub mod config_dir;
pub mod instantiator;
pub mod json_store;

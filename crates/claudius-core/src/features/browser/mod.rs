//! Browser feature implementations.
//!
//! Concrete implementations of `ProjectSource` and `ProjectRegistry`
//! traits from `core::browser`. Includes JSONL parsing, filesystem
//! scanning, and JSON-file-backed registry.

pub mod jsonl_parser;
pub mod registry;
pub mod scanner;
pub mod session_cache;

#[cfg(test)]
mod test_fixtures;

pub use registry::JsonProjectRegistry;
pub use scanner::FsProjectSource;

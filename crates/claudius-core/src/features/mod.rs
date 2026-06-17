//! Feature implementations.
//!
//! Each subdirectory contains concrete implementations of traits
//! defined in `core/`. Features may depend on `core/` and `shared/`
//! but never the other way around.

pub mod browser;
pub mod pty;
pub mod settings;
pub mod skill;
pub mod startup;
pub mod template;

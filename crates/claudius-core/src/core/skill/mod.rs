//! Skill domain: slash command types and errors for discovery.
//!
//! This module defines the core types used by the skill discovery system
//! to represent slash commands from built-in, project, and personal sources.

pub mod error;
pub mod types;

// Barrel re-exports
pub use error::{Result, SkillError};
pub use types::{SlashCommand, SlashCommandSource};

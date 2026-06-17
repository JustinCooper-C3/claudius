//! Persona engine subsystem.
//!
//! Provides composable reasoning lenses for multi-perspective artifact review,
//! consensus evaluation, persona composition, and dissent audit logging.
//!
//! # Public API
//!
//! - [`PersonaEngine`] — trait for persona-based artifact review
//! - [`Persona`] — composable reasoning lens definition
//! - [`PersonaPass`] — result of a single persona review pass
//! - [`PersonaVerdict`] — approve / object / abstain
//! - [`PersonaFinding`] — specific finding from a review
//! - [`FindingSeverity`] — blocker / warning / suggestion
//! - [`ConsensusResult`] — outcome of N-of-M consensus evaluation
//! - [`ConsensusVerdict`] — approved / blocked / insufficient votes
//! - [`DissentRecord`] — audit record for overruled objections
//! - [`PersonaError`] — domain error enum

pub mod error;
pub mod traits;

// Re-export public API for barrel imports.
pub use error::{PersonaError, Result};
pub use traits::{
    ConsensusResult, ConsensusVerdict, DissentRecord, FindingSeverity, Persona, PersonaEngine,
    PersonaFinding, PersonaPass, PersonaVerdict,
};

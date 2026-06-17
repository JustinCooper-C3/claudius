//! Observability subsystem: tracing, metrics, and structured logging.
//!
//! All traits and types in this module are behind `#[cfg(feature = "telemetry")]`
//! for zero-cost opt-out. The `ObservabilityError` type is always available
//! since other modules may reference it in signatures regardless of feature state.

pub mod error;

#[cfg(feature = "telemetry")]
pub mod traits;

// Re-export error types (always available).
pub use error::{ObservabilityError, Result};

// Re-export trait types when telemetry is enabled.
#[cfg(feature = "telemetry")]
pub use traits::{
    CostAttribution, LogEvent, LogLevel, Metrics, SpanContext, SpanKind, Subsystem,
    ThinkingTraceStep, Tracer,
};

//! Branded ID newtypes for Claudius.
//!
//! All IDs wrap `uuid::Uuid` and derive the full set required by standards:
//! `Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize, Type`.
//! Each implements `Display` (delegates to the inner UUID) and `new()` for
//! generating fresh IDs via `Uuid::new_v4()`.
//!
//! These live in `shared/` because they have zero imports from `core/` —
//! they are pure value types used across all subsystems.

use std::fmt;

use serde::{Deserialize, Serialize};
use specta::Type;
use uuid::Uuid;

/// Unique identifier for an agent session.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize, Type)]
pub struct SessionId(pub Uuid);

impl SessionId {
    /// Create a new random session ID.
    pub fn new() -> Self {
        Self(Uuid::new_v4())
    }
}

impl Default for SessionId {
    fn default() -> Self {
        Self::new()
    }
}

impl fmt::Display for SessionId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", self.0)
    }
}

/// Unique identifier for a workflow DAG instance.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize, Type)]
pub struct WorkflowId(pub Uuid);

impl WorkflowId {
    /// Create a new random workflow ID.
    pub fn new() -> Self {
        Self(Uuid::new_v4())
    }
}

impl Default for WorkflowId {
    fn default() -> Self {
        Self::new()
    }
}

impl fmt::Display for WorkflowId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", self.0)
    }
}

/// Unique identifier for a node within a workflow DAG.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize, Type)]
pub struct NodeId(pub Uuid);

impl NodeId {
    /// Create a new random node ID.
    pub fn new() -> Self {
        Self(Uuid::new_v4())
    }
}

impl Default for NodeId {
    fn default() -> Self {
        Self::new()
    }
}

impl fmt::Display for NodeId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", self.0)
    }
}

/// Unique identifier for an observability span (OpenTelemetry-style).
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize, Type)]
pub struct SpanId(pub Uuid);

impl SpanId {
    /// Create a new random span ID.
    pub fn new() -> Self {
        Self(Uuid::new_v4())
    }
}

impl Default for SpanId {
    fn default() -> Self {
        Self::new()
    }
}

impl fmt::Display for SpanId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", self.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn session_id_display_matches_inner_uuid() {
        let uuid = Uuid::new_v4();
        let id = SessionId(uuid);
        assert_eq!(id.to_string(), uuid.to_string());
    }

    #[test]
    fn workflow_id_display_matches_inner_uuid() {
        let uuid = Uuid::new_v4();
        let id = WorkflowId(uuid);
        assert_eq!(id.to_string(), uuid.to_string());
    }

    #[test]
    fn node_id_display_matches_inner_uuid() {
        let uuid = Uuid::new_v4();
        let id = NodeId(uuid);
        assert_eq!(id.to_string(), uuid.to_string());
    }

    #[test]
    fn span_id_display_matches_inner_uuid() {
        let uuid = Uuid::new_v4();
        let id = SpanId(uuid);
        assert_eq!(id.to_string(), uuid.to_string());
    }

    #[test]
    fn ids_are_unique() {
        let a = SessionId::new();
        let b = SessionId::new();
        assert_ne!(a, b);
    }

    #[test]
    fn ids_are_hashable() {
        use std::collections::HashSet;
        let mut set = HashSet::new();
        let id = SessionId::new();
        set.insert(id.clone());
        assert!(set.contains(&id));
    }

    #[test]
    fn ids_serialize_deserialize_roundtrip() {
        let id = SessionId::new();
        let json = serde_json::to_string(&id).unwrap();
        let deserialized: SessionId = serde_json::from_str(&json).unwrap();
        assert_eq!(id, deserialized);
    }
}

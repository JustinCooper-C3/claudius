//! Typed event system for inter-subsystem communication.
//!
//! All subsystem events are nested under [`SystemEvent`], dispatched over
//! dual channels:
//!
//! - **Critical** (`tokio::sync::mpsc`): guaranteed delivery with backpressure.
//!   Used for events that require a response or must not be lost (session
//!   crashes, gate notifications, circuit breakers, account thresholds).
//! - **Informational** (`tokio::sync::broadcast`): fire-and-forget, lossy
//!   under pressure. Used for progress updates, metric ticks, and
//!   notifications where missing one is acceptable.
//!
//! Adding a new variant to any sub-event enum forces compile-time handling
//! in every `match` arm -- exhaustive matching is the enforcement mechanism.
//!
//! # Consumer contract
//!
//! **Consumers must not block producers.** Event handlers should process
//! events quickly or spawn a task for heavy work. Blocking a critical event
//! receiver stalls the mpsc sender (backpressure). Blocking a broadcast
//! receiver causes lag and eventually dropped events when the buffer fills.
//!
//! # Clone requirement
//!
//! All events derive `Clone` because `broadcast::Sender::send` requires it.
//! Keep event payloads lightweight (IDs and short strings, not large blobs).

use crate::shared::id::{NodeId, SessionId, WorkflowId};

/// The top-level system event enum. All subsystem events are nested variants.
///
/// Dispatched over dual channels: `mpsc` for critical events (guaranteed
/// delivery) and `broadcast` for informational events (fire-and-forget).
/// Subscribers pattern-match on variants they care about and ignore the rest.
#[derive(Debug, Clone)]
pub enum SystemEvent {
    Session(SessionEvent),
    Workflow(WorkflowEvent),
    Memory(MemoryEvent),
    AgentLoop(AgentLoopEvent),
    Mcp(McpEvent),
    Plugin(PluginEvent),
    Reliability(ReliabilityEvent),
    Account(AccountEvent),
}

/// Session lifecycle events.
#[derive(Debug, Clone)]
pub enum SessionEvent {
    StateChanged {
        session_id: SessionId,
    },
    CheckpointReached {
        session_id: SessionId,
        checkpoint_id: String,
    },
    BadgeUpdated {
        session_id: SessionId,
        badge: crate::core::session::Badge,
    },
    SessionCreated {
        session_id: SessionId,
    },
    SessionRecovered {
        session_id: SessionId,
    },
}

/// Workflow execution events.
#[derive(Debug, Clone)]
pub enum WorkflowEvent {
    GateReached {
        workflow_id: WorkflowId,
        node_id: NodeId,
        gate_type: String,
    },
    NodeCompleted {
        workflow_id: WorkflowId,
        node_id: NodeId,
    },
    NodeFailed {
        workflow_id: WorkflowId,
        node_id: NodeId,
        error: String,
    },
    WorkflowPaused {
        workflow_id: WorkflowId,
    },
    WorkflowResumed {
        workflow_id: WorkflowId,
    },
}

/// Memory subsystem events.
#[derive(Debug, Clone)]
pub enum MemoryEvent {
    EntityExtracted {
        entity_type: String,
        entity_id: String,
    },
    ContradictionDetected {
        existing_id: String,
        new_content: String,
    },
    CompactionOccurred {
        session_id: String,
        tokens_freed: u32,
    },
    TierHealthChanged {
        tier: String,
        score: f32,
    },
}

/// Agent loop execution events.
#[derive(Debug, Clone)]
pub enum AgentLoopEvent {
    TurnCompleted {
        session_id: String,
        turn_number: u32,
        usage: crate::core::agent_loop::TokenUsage,
    },
    ToolInvoked {
        session_id: String,
        tool_name: String,
        duration_ms: u64,
    },
    LoopTerminated {
        session_id: String,
        reason: String,
    },
}

/// MCP server/client connection events.
#[derive(Debug, Clone)]
pub enum McpEvent {
    ServerConnected {
        server_uri: String,
    },
    ServerDisconnected {
        server_uri: String,
    },
    ToolDiscovered {
        server_uri: String,
        tool_name: String,
    },
}

/// Plugin lifecycle events.
#[derive(Debug, Clone)]
pub enum PluginEvent {
    Activated { plugin_name: String },
    Deactivated { plugin_name: String },
    Error { plugin_name: String, error: String },
}

/// Reliability and self-correction events.
#[derive(Debug, Clone)]
pub enum ReliabilityEvent {
    CircuitBreakerTripped {
        breaker_type: String,
        session_id: String,
    },
    RegroundingTriggered {
        session_id: String,
    },
    ConfidenceDropped {
        session_id: String,
        confidence: f32,
    },
}

/// Account and cost tracking events.
#[derive(Debug, Clone)]
pub enum AccountEvent {
    ThresholdReached {
        account_id: String,
        usage_pct: f32,
    },
    CostRecorded {
        account_id: String,
        session_id: String,
        cost_usd: f64,
    },
}

// ---------------------------------------------------------------------------
// Dual-channel event bus
// ---------------------------------------------------------------------------

/// Critical events use mpsc (guaranteed delivery, backpressure).
/// Informational events use broadcast (fire-and-forget, lossy under pressure).
///
/// Critical: Session(StateChanged/Crashed), Workflow(GateReached/NodeFailed),
///           Reliability(CircuitBreakerTripped), Account(ThresholdReached)
/// Informational: AgentLoop(TurnCompleted), Memory(EntryAdded), Mcp(ToolInvoked),
///                progress ticks, metric updates
pub type CriticalEventSender = tokio::sync::mpsc::Sender<SystemEvent>;
pub type CriticalEventReceiver = tokio::sync::mpsc::Receiver<SystemEvent>;

pub type InfoEventSender = tokio::sync::broadcast::Sender<SystemEvent>;
pub type InfoEventReceiver = tokio::sync::broadcast::Receiver<SystemEvent>;

/// Create the dual event bus: mpsc for critical, broadcast for informational.
///
/// # Arguments
///
/// * `critical_buffer` — capacity of the mpsc channel for critical events.
/// * `info_capacity` — capacity of the broadcast channel for informational events.
///
/// # Returns
///
/// A tuple of `(critical_sender, critical_receiver)` and `(info_sender, info_receiver)`.
pub fn create_event_bus(
    critical_buffer: usize,
    info_capacity: usize,
) -> (
    (CriticalEventSender, CriticalEventReceiver),
    (InfoEventSender, InfoEventReceiver),
) {
    let (critical_tx, critical_rx) = tokio::sync::mpsc::channel(critical_buffer);
    let (info_tx, info_rx) = tokio::sync::broadcast::channel(info_capacity);
    ((critical_tx, critical_rx), (info_tx, info_rx))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn create_event_bus_returns_both_channel_pairs() {
        let ((critical_tx, _critical_rx), (info_tx, _info_rx)) = create_event_bus(16, 64);

        // Verify we can clone senders (required for multi-producer usage).
        let _critical_clone = critical_tx.clone();
        let _info_clone = info_tx.clone();
    }

    #[test]
    fn system_event_is_clone() {
        let event = SystemEvent::Plugin(PluginEvent::Activated {
            plugin_name: "test".to_string(),
        });
        let _cloned = event.clone();
    }

    #[test]
    fn system_event_is_debug() {
        let event = SystemEvent::Session(SessionEvent::StateChanged {
            session_id: crate::shared::id::SessionId::new(),
        });
        let debug_str = format!("{:?}", event);
        assert!(debug_str.contains("StateChanged"));
    }
}

//! `StartupOrchestrator` — manages the lifecycle of startup loading activities.
//!
//! This is a concrete struct (not trait-based) because startup orchestration
//! is infrastructure, not a swappable domain abstraction. The `StartupEmitter`
//! trait provides testability without coupling to `tauri::AppHandle`.

use std::sync::Mutex;

use crate::core::startup::{ActivityStatus, LoadingActivity, StartupComplete, StartupError};

/// Abstraction for emitting startup events.
///
/// This is a local testability abstraction, not a DI contract in `core/`.
/// The Tauri adapter (`TauriEmitter`) implements this in the `src-tauri` crate.
pub trait StartupEmitter: Send + Sync {
    /// Emit an activity update event.
    fn emit_activity(&self, activity: &LoadingActivity);
    /// Emit the startup-complete summary event.
    fn emit_complete(&self, summary: &StartupComplete);
}

/// Tracks registered startup activities and emits events as they progress.
///
/// Uses interior mutability (`Mutex<Vec<LoadingActivity>>`) since all mutations
/// happen on the async runtime thread during setup, and we need `&self` for
/// the borrow checker when passing into closures.
pub struct StartupOrchestrator {
    activities: Mutex<Vec<LoadingActivity>>,
    emitter: Box<dyn StartupEmitter>,
}

impl StartupOrchestrator {
    /// Create a new orchestrator with the given event emitter.
    pub fn new(emitter: Box<dyn StartupEmitter>) -> Self {
        Self {
            activities: Mutex::new(Vec::new()),
            emitter,
        }
    }

    /// Register a new activity with the given id and label.
    ///
    /// Activities start in `Pending` status. Returns `&Self` for fluent chaining.
    /// Uses interior mutability so the orchestrator can be shared via `Arc`.
    pub fn register(&self, id: &str, label: &str) -> &Self {
        let mut activities = self.activities.lock().expect("startup mutex poisoned");
        // Check for duplicates — log a warning but don't panic during startup
        if activities.iter().any(|a| a.id == id) {
            tracing::warn!(id, "duplicate startup activity registration, ignoring");
            return self;
        }
        activities.push(LoadingActivity {
            id: id.to_string(),
            label: label.to_string(),
            status: ActivityStatus::Pending,
            detail: None,
        });
        self
    }

    /// Mark an activity as running and emit an update event.
    pub fn start(&self, id: &str) -> Result<(), StartupError> {
        let mut activities = self.activities.lock().expect("startup mutex poisoned");
        let activity = activities
            .iter_mut()
            .find(|a| a.id == id)
            .ok_or_else(|| StartupError::ActivityNotFound { id: id.to_string() })?;
        activity.status = ActivityStatus::Running;
        self.emitter.emit_activity(activity);
        Ok(())
    }

    /// Update the detail text of a running activity and emit an update event.
    pub fn update(&self, id: &str, detail: &str) -> Result<(), StartupError> {
        let mut activities = self.activities.lock().expect("startup mutex poisoned");
        let activity = activities
            .iter_mut()
            .find(|a| a.id == id)
            .ok_or_else(|| StartupError::ActivityNotFound { id: id.to_string() })?;
        activity.detail = Some(detail.to_string());
        self.emitter.emit_activity(activity);
        Ok(())
    }

    /// Mark an activity as completed and emit an update event.
    pub fn complete(&self, id: &str) -> Result<(), StartupError> {
        let mut activities = self.activities.lock().expect("startup mutex poisoned");
        let activity = activities
            .iter_mut()
            .find(|a| a.id == id)
            .ok_or_else(|| StartupError::ActivityNotFound { id: id.to_string() })?;
        activity.status = ActivityStatus::Completed;
        self.emitter.emit_activity(activity);
        Ok(())
    }

    /// Mark an activity as failed and emit an update event.
    ///
    /// Failed activities are logged but do NOT block startup.
    pub fn fail(&self, id: &str) -> Result<(), StartupError> {
        let mut activities = self.activities.lock().expect("startup mutex poisoned");
        let activity = activities
            .iter_mut()
            .find(|a| a.id == id)
            .ok_or_else(|| StartupError::ActivityNotFound { id: id.to_string() })?;
        activity.status = ActivityStatus::Failed;
        tracing::warn!(id, "startup activity failed");
        self.emitter.emit_activity(activity);
        Ok(())
    }

    /// Emit the startup-complete summary event.
    ///
    /// Should be called after all activities have either completed or failed.
    pub fn finish(&self) {
        let activities = self.activities.lock().expect("startup mutex poisoned");
        let total = activities.len();
        let completed = activities
            .iter()
            .filter(|a| a.status == ActivityStatus::Completed)
            .count();
        let failed = activities
            .iter()
            .filter(|a| a.status == ActivityStatus::Failed)
            .count();
        self.emitter.emit_complete(&StartupComplete {
            total_activities: total,
            completed,
            failed,
        });
    }

    /// Get a snapshot of all registered activities.
    pub fn get_all(&self) -> Vec<LoadingActivity> {
        self.activities
            .lock()
            .expect("startup mutex poisoned")
            .clone()
    }

    /// Check if all registered activities are completed or failed.
    pub fn is_all_done(&self) -> bool {
        let activities = self.activities.lock().expect("startup mutex poisoned");
        activities
            .iter()
            .all(|a| matches!(a.status, ActivityStatus::Completed | ActivityStatus::Failed))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex as StdMutex};

    /// Captures emitted events for test assertions.
    #[derive(Debug, Clone)]
    enum EmittedEvent {
        Activity(LoadingActivity),
        Complete(StartupComplete),
    }

    struct MockEmitter {
        events: Arc<StdMutex<Vec<EmittedEvent>>>,
    }

    impl MockEmitter {
        fn new() -> (Self, Arc<StdMutex<Vec<EmittedEvent>>>) {
            let events = Arc::new(StdMutex::new(Vec::new()));
            (
                Self {
                    events: events.clone(),
                },
                events,
            )
        }
    }

    impl StartupEmitter for MockEmitter {
        fn emit_activity(&self, activity: &LoadingActivity) {
            self.events
                .lock()
                .unwrap()
                .push(EmittedEvent::Activity(activity.clone()));
        }

        fn emit_complete(&self, summary: &StartupComplete) {
            self.events
                .lock()
                .unwrap()
                .push(EmittedEvent::Complete(summary.clone()));
        }
    }

    fn make_orchestrator() -> (StartupOrchestrator, Arc<StdMutex<Vec<EmittedEvent>>>) {
        let (emitter, events) = MockEmitter::new();
        (StartupOrchestrator::new(Box::new(emitter)), events)
    }

    #[test]
    fn test_register_activity() {
        let (orch, _events) = make_orchestrator();
        orch.register("load-config", "Loading configuration...");

        let activities = orch.get_all();
        assert_eq!(activities.len(), 1);
        assert_eq!(activities[0].id, "load-config");
        assert_eq!(activities[0].label, "Loading configuration...");
        assert_eq!(activities[0].status, ActivityStatus::Pending);
        assert!(activities[0].detail.is_none());
    }

    #[test]
    fn test_register_duplicate_activity() {
        let (orch, _events) = make_orchestrator();
        orch.register("load-config", "Loading configuration...");
        orch.register("load-config", "Loading configuration again...");

        // Duplicate is ignored (with warning log)
        let activities = orch.get_all();
        assert_eq!(activities.len(), 1);
        assert_eq!(activities[0].label, "Loading configuration...");
    }

    #[test]
    fn test_start_activity() {
        let (orch, events) = make_orchestrator();
        orch.register("load-config", "Loading configuration...");
        orch.start("load-config").unwrap();

        let activities = orch.get_all();
        assert_eq!(activities[0].status, ActivityStatus::Running);

        let captured = events.lock().unwrap();
        assert_eq!(captured.len(), 1);
        match &captured[0] {
            EmittedEvent::Activity(a) => {
                assert_eq!(a.id, "load-config");
                assert_eq!(a.status, ActivityStatus::Running);
            }
            _ => panic!("expected Activity event"),
        }
    }

    #[test]
    fn test_update_activity_detail() {
        let (orch, events) = make_orchestrator();
        orch.register("discover", "Discovering projects...");
        orch.start("discover").unwrap();
        orch.update("discover", "47 found").unwrap();

        let activities = orch.get_all();
        assert_eq!(activities[0].detail.as_deref(), Some("47 found"));

        let captured = events.lock().unwrap();
        assert_eq!(captured.len(), 2); // start + update
    }

    #[test]
    fn test_complete_activity() {
        let (orch, events) = make_orchestrator();
        orch.register("load-config", "Loading configuration...");
        orch.start("load-config").unwrap();
        orch.complete("load-config").unwrap();

        let activities = orch.get_all();
        assert_eq!(activities[0].status, ActivityStatus::Completed);

        let captured = events.lock().unwrap();
        assert_eq!(captured.len(), 2); // start + complete
    }

    #[test]
    fn test_fail_activity() {
        let (orch, events) = make_orchestrator();
        orch.register("discover", "Discovering projects...");
        orch.start("discover").unwrap();
        orch.fail("discover").unwrap();

        let activities = orch.get_all();
        assert_eq!(activities[0].status, ActivityStatus::Failed);

        let captured = events.lock().unwrap();
        assert_eq!(captured.len(), 2); // start + fail
    }

    #[test]
    fn test_start_unknown_activity() {
        let (orch, _events) = make_orchestrator();
        let result = orch.start("nonexistent");
        assert!(result.is_err());
        match result.unwrap_err() {
            StartupError::ActivityNotFound { id } => assert_eq!(id, "nonexistent"),
            _ => panic!("expected ActivityNotFound"),
        }
    }

    #[test]
    fn test_is_all_done_when_all_completed() {
        let (orch, _events) = make_orchestrator();
        orch.register("a", "A...");
        orch.register("b", "B...");
        orch.start("a").unwrap();
        orch.complete("a").unwrap();
        orch.start("b").unwrap();
        orch.complete("b").unwrap();

        assert!(orch.is_all_done());
    }

    #[test]
    fn test_is_all_done_when_mixed_complete_and_failed() {
        let (orch, _events) = make_orchestrator();
        orch.register("a", "A...");
        orch.register("b", "B...");
        orch.start("a").unwrap();
        orch.complete("a").unwrap();
        orch.start("b").unwrap();
        orch.fail("b").unwrap();

        assert!(orch.is_all_done());
    }

    #[test]
    fn test_is_all_done_when_some_pending() {
        let (orch, _events) = make_orchestrator();
        orch.register("a", "A...");
        orch.register("b", "B...");
        orch.start("a").unwrap();
        orch.complete("a").unwrap();

        assert!(!orch.is_all_done());
    }

    #[test]
    fn test_finish_emits_summary() {
        let (orch, events) = make_orchestrator();
        orch.register("a", "A...");
        orch.register("b", "B...");
        orch.register("c", "C...");
        orch.start("a").unwrap();
        orch.complete("a").unwrap();
        orch.start("b").unwrap();
        orch.complete("b").unwrap();
        orch.start("c").unwrap();
        orch.fail("c").unwrap();
        orch.finish();

        let captured = events.lock().unwrap();
        let last = captured.last().unwrap();
        match last {
            EmittedEvent::Complete(s) => {
                assert_eq!(s.total_activities, 3);
                assert_eq!(s.completed, 2);
                assert_eq!(s.failed, 1);
            }
            _ => panic!("expected Complete event"),
        }
    }

    #[test]
    fn test_fluent_registration() {
        let (orch, _events) = make_orchestrator();
        orch.register("a", "A...")
            .register("b", "B...")
            .register("c", "C...");

        assert_eq!(orch.get_all().len(), 3);
    }
}

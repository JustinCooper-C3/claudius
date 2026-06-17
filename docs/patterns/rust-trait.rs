// Pattern: Rust Trait Definition with DI
// Location: src-tauri/src/core/<domain>/traits.rs (trait), src-tauri/src/features/<domain>/<impl>.rs (concrete impl)
// Replace "Session" with your domain name.

use std::sync::Arc;

// Core traits use #[async_trait] because they are dyn-dispatched via Arc<dyn Trait>. Non-dyn traits use native async fn.
use async_trait::async_trait;

use crate::core::session::error::Result;
use crate::core::session::types::{Session, SessionMetadata};
use crate::shared::id::SessionId;

// Lives in core/<domain>/traits.rs (NEVER in features/).
// Requires Send + Sync for Tauri async command compatibility.
// Method names: snake_case, verb-first (execute, get, create, is_active).

/// Manages session lifecycle: creation, retrieval, updates, and deletion.
///
/// Implementations may use SQLite (`SqliteSessionManager`), in-memory
/// storage (`InMemorySessionManager`), or other backends. The choice is
/// made at the composition root (`app.rs`), not by consumers.
#[async_trait]
pub trait SessionManager: Send + Sync {
    /// Create a new session with the given name.
    /// Returns the created session with a generated ID and Active state.
    async fn create(&self, name: &str) -> Result<Session>;

    /// Retrieve a session by its ID.
    /// Returns `SessionError::NotFound` if the session does not exist.
    async fn get(&self, id: &SessionId) -> Result<Session>;

    /// List all sessions, ordered by most recently updated.
    async fn list(&self) -> Result<Vec<Session>>;

    /// Update an existing session's metadata and state.
    /// Returns `SessionError::NotFound` if the session does not exist.
    async fn update(&self, session: &Session) -> Result<()>;

    /// Delete a session by ID.
    /// Returns `SessionError::NotFound` if the session does not exist.
    async fn delete(&self, id: &SessionId) -> Result<()>;
}

// Barrel re-export (src-tauri/src/core/session/mod.rs):
//
//   mod error;
//   mod traits;
//   mod types;
//
//   pub use error::{SessionError, Result};
//   pub use traits::SessionManager;
//   pub use types::{Session, SessionMetadata, SessionState};

// Usage in commands (Arc<dyn Trait> via Tauri State):
//
//   #[tauri::command]
//   #[specta::specta]
//   pub async fn get_session(
//       id: String,
//       session_mgr: State<'_, Arc<dyn SessionManager>>,
//   ) -> Result<Session, CommandError> {
//       session_mgr.get(&id.into()).await.map_err(CommandError::from)
//   }

// Composition root wiring (app.rs) -- the ONLY place that knows concrete types:
//
//   let session_manager: Arc<dyn SessionManager> = Arc::new(
//       SqliteSessionManager::new(&config.database_path)?
//   );

#[cfg(test)]
mod tests {
    use super::*;

    // Use tokio::sync::Mutex when lock is held across .await. Use std::sync::Mutex for sync-only critical sections.

    /// Test double for SessionManager.
    /// Returns canned responses for unit testing.
    struct MockSessionManager {
        sessions: tokio::sync::Mutex<Vec<Session>>,
    }

    impl MockSessionManager {
        /// Create a mock with pre-loaded sessions for testing.
        fn with_sessions(sessions: Vec<Session>) -> Self {
            Self { sessions: tokio::sync::Mutex::new(sessions) }
        }

        /// Create an empty mock.
        fn empty() -> Self {
            Self { sessions: tokio::sync::Mutex::new(vec![]) }
        }
    }

    #[async_trait]
    impl SessionManager for MockSessionManager {
        async fn create(&self, name: &str) -> Result<Session> {
            Ok(Session {
                id: SessionId::new_v4(),
                name: name.into(),
                state: SessionState::Active,
                metadata: SessionMetadata::default(),
            })
        }

        async fn get(&self, id: &SessionId) -> Result<Session> {
            self.sessions
                .lock()
                .await
                .iter()
                .find(|s| &s.id == id)
                .cloned()
                .ok_or(SessionError::NotFound { id: id.clone() })
        }

        async fn list(&self) -> Result<Vec<Session>> {
            Ok(self.sessions.lock().await.clone())
        }

        async fn update(&self, _session: &Session) -> Result<()> {
            Ok(())
        }

        async fn delete(&self, id: &SessionId) -> Result<()> {
            let sessions = self.sessions.lock().await;
            if sessions.iter().any(|s| &s.id == id) {
                Ok(())
            } else {
                Err(SessionError::NotFound { id: id.clone() })
            }
        }
    }

    // Test naming: test_<behavior>_when_<condition> or test_<behavior>_<result>

    #[tokio::test]
    async fn test_create_session_returns_active_state() {
        let mgr = MockSessionManager::empty();
        let session = mgr.create("my session").await.unwrap();
        assert_eq!(session.state, SessionState::Active);
        assert_eq!(session.name, "my session");
    }

    #[tokio::test]
    async fn test_get_session_returns_not_found_when_missing() {
        let mgr = MockSessionManager::empty();
        let result = mgr.get(&SessionId::from("nonexistent")).await;
        assert!(matches!(result, Err(SessionError::NotFound { .. })));
    }
}

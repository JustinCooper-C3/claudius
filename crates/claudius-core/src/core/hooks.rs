//! Hook system for cross-cutting concerns in the agent loop.
//!
//! Hooks are individual single-method traits composed via `HookRegistry`.
//! Each hook point corresponds to a phase in the TAOR cycle:
//!
//! - `PreThinkHook`: runs before the think step (persona injection, context assembly, memory hydration)
//! - `PostActHook`: runs after the act step (circuit breaker, observability, cost tracking)
//! - `PostObserveHook`: runs after the observe step (memory extraction, summarization, event emission)
//!
//! # Send + Sync
//!
//! All hook traits require `Send + Sync` for use as `Arc<dyn Trait>` across
//! async task boundaries in Tokio. The `HookRegistry` holds hooks as
//! `Vec<Arc<dyn XxxHook>>` and executes them sequentially in registration order.

use std::sync::Arc;

use thiserror::Error;

use crate::core::agent_loop::{ActResult, Message, ObserveResult};

// ---------------------------------------------------------------------------
// HookError
// ---------------------------------------------------------------------------

/// Typed error for hook failures.
///
/// Wraps the underlying error with hook identity and phase for diagnostics.
/// Converted into `AgentLoopError::HookFailed` via `#[from]`.
#[derive(Debug, Error)]
pub enum HookError {
    /// A hook failed during execution.
    #[error("hook '{hook_name}' failed during {phase}: {message}")]
    Failed {
        /// The name of the hook that failed (from `XxxHook::name()`).
        hook_name: String,
        /// Which TAOR phase the hook was running in (e.g., "pre_think", "post_act").
        phase: String,
        /// Human-readable description of the failure.
        message: String,
        /// The underlying error, if any.
        #[source]
        source: Box<dyn std::error::Error + Send + Sync>,
    },
}

// ---------------------------------------------------------------------------
// HookAction
// ---------------------------------------------------------------------------

/// Action a hook can request after execution.
///
/// Returned by `PostActHook::post_act()` to influence loop control flow.
#[derive(Debug, Clone)]
pub enum HookAction {
    /// Continue the loop normally.
    Continue,
    /// Terminate the loop with a reason.
    Terminate(String),
    /// Skip the current turn's remaining hooks.
    SkipRemainingHooks,
}

// ---------------------------------------------------------------------------
// Hook traits
// ---------------------------------------------------------------------------

/// Runs before the think step.
///
/// Use cases: persona injection, context assembly, memory hydration.
/// Hooks may mutate the message list (e.g., prepend system prompts).
///
/// # Async rationale
///
/// Async because hooks may need to query memory stores or perform I/O
/// for context assembly.
///
/// # Cancellation
///
/// Dropping is safe -- pre-think hooks are read/write on in-memory state only.
/// Any I/O side effects (e.g., memory queries) are idempotent.
#[async_trait::async_trait]
pub trait PreThinkHook: Send + Sync {
    /// Mutate messages before the think step.
    async fn pre_think(&self, messages: &mut Vec<Message>) -> Result<(), HookError>;

    /// Hook name for observability and ordering.
    fn name(&self) -> &str;
}

/// Runs after the act step.
///
/// Use cases: circuit breaker checks, observability recording,
/// diff size validation, cost tracking.
///
/// Returns a `HookAction` to influence loop control flow.
///
/// # Async rationale
///
/// Async because hooks may record metrics or emit events via async channels.
///
/// # Cancellation
///
/// Dropping is safe -- post-act hooks are observational. Partial metric
/// recording is acceptable.
#[async_trait::async_trait]
pub trait PostActHook: Send + Sync {
    /// Inspect the act result and return a control flow action.
    async fn post_act(
        &self,
        act_result: &ActResult,
        turn_count: u32,
    ) -> Result<HookAction, HookError>;

    /// Hook name for observability and ordering.
    fn name(&self) -> &str;
}

/// Runs after the observe step.
///
/// Use cases: memory extraction, summarization triggers, event emission.
///
/// # Async rationale
///
/// Async because hooks may write to memory stores or emit events.
///
/// # Cancellation
///
/// Dropping is safe -- post-observe hooks are write-optional. Missed memory
/// extractions will be caught on the next turn or session summary.
#[async_trait::async_trait]
pub trait PostObserveHook: Send + Sync {
    /// Process observation results for memory extraction, summarization, etc.
    async fn post_observe(
        &self,
        observe_result: &ObserveResult,
        messages: &[Message],
    ) -> Result<(), HookError>;

    /// Hook name for observability and ordering.
    fn name(&self) -> &str;
}

// ---------------------------------------------------------------------------
// HookRegistry
// ---------------------------------------------------------------------------

/// Registry that holds all hooks and runs them in order.
///
/// The composition root registers hooks at startup. The agent loop
/// calls `run_pre_think`, `run_post_act`, `run_post_observe`
/// at the appropriate points in the TAOR cycle.
///
/// Hooks execute sequentially in registration order. For `PostActHook`,
/// execution short-circuits on `Terminate` or `SkipRemainingHooks`.
pub struct HookRegistry {
    /// Pre-think hooks, executed in registration order.
    pub pre_think: Vec<Arc<dyn PreThinkHook>>,
    /// Post-act hooks, executed in registration order.
    pub post_act: Vec<Arc<dyn PostActHook>>,
    /// Post-observe hooks, executed in registration order.
    pub post_observe: Vec<Arc<dyn PostObserveHook>>,
}

impl HookRegistry {
    /// Create an empty registry with no hooks registered.
    pub fn new() -> Self {
        Self {
            pre_think: Vec::new(),
            post_act: Vec::new(),
            post_observe: Vec::new(),
        }
    }

    /// Register a pre-think hook. Hooks run in registration order.
    pub fn register_pre_think(&mut self, hook: Arc<dyn PreThinkHook>) {
        self.pre_think.push(hook);
    }

    /// Register a post-act hook. Hooks run in registration order.
    pub fn register_post_act(&mut self, hook: Arc<dyn PostActHook>) {
        self.post_act.push(hook);
    }

    /// Register a post-observe hook. Hooks run in registration order.
    pub fn register_post_observe(&mut self, hook: Arc<dyn PostObserveHook>) {
        self.post_observe.push(hook);
    }

    /// Run all pre-think hooks in order.
    ///
    /// Short-circuits on the first error. Hooks that already executed
    /// successfully are not rolled back.
    ///
    /// # Cancellation
    ///
    /// Safe to cancel — delegates to individual hooks which are cancellation-safe.
    pub async fn run_pre_think(&self, messages: &mut Vec<Message>) -> Result<(), HookError> {
        for hook in &self.pre_think {
            hook.pre_think(messages).await?;
        }
        Ok(())
    }

    /// Run all post-act hooks in order.
    ///
    /// Returns `HookAction::Continue` if all hooks continue.
    /// Short-circuits on `Terminate` or `SkipRemainingHooks`.
    ///
    /// # Cancellation
    ///
    /// Safe to cancel — delegates to individual hooks which are cancellation-safe.
    pub async fn run_post_act(
        &self,
        act_result: &ActResult,
        turn_count: u32,
    ) -> Result<HookAction, HookError> {
        for hook in &self.post_act {
            match hook.post_act(act_result, turn_count).await? {
                HookAction::Continue => continue,
                action => return Ok(action),
            }
        }
        Ok(HookAction::Continue)
    }

    /// Run all post-observe hooks in order.
    ///
    /// Short-circuits on the first error. Hooks that already executed
    /// successfully are not rolled back.
    ///
    /// # Cancellation
    ///
    /// Safe to cancel — delegates to individual hooks which are cancellation-safe.
    pub async fn run_post_observe(
        &self,
        observe_result: &ObserveResult,
        messages: &[Message],
    ) -> Result<(), HookError> {
        for hook in &self.post_observe {
            hook.post_observe(observe_result, messages).await?;
        }
        Ok(())
    }
}

impl Default for HookRegistry {
    fn default() -> Self {
        Self::new()
    }
}

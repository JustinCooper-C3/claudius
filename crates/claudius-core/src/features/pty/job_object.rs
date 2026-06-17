//! Job Object FFI wrapper: per-pane process-tree kill via
//! `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`.
//!
//! [`JobObject`] is a safe wrapper over the Windows Job Object APIs. A
//! pane's child process is assigned to a freshly created job immediately
//! after spawn; closing the job handle (via [`Drop`]) terminates every
//! process in the tree, the `claude` Node parent and all descendants, which
//! is the backbone of reliable pane teardown (design Section 8, R-005.1).
//!
//! External failures map to `PtyError::Internal` with context strings;
//! windows-crate error types never leak into the domain enum (no `#[from]`).
//!
//! On non-Windows targets a no-op stub keeps cross-platform `cargo check`
//! green; only Windows is built and supported in this milestone.
//
// Justification (unsafe policy, docs/standards.md): the windows crate
// exposes the Job Object and process APIs (CreateJobObjectW,
// SetInformationJobObject, AssignProcessToJobObject, OpenProcess,
// CloseHandle) as unsafe extern functions; no safe wrapper exists. This
// module is the single opt-out from the crate-root #[deny(unsafe_code)];
// every unsafe block carries a SAFETY comment.
#![allow(unsafe_code)]

#[cfg(windows)]
mod windows_impl {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{CloseHandle, HANDLE};
    use windows::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
        SetInformationJobObject, JOBOBJECT_BASIC_LIMIT_INFORMATION,
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_SET_QUOTA, PROCESS_TERMINATE};

    use crate::core::pty::error::{PtyError, Result};

    /// Owning wrapper around a Windows Job Object handle configured with
    /// `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`.
    ///
    /// Dropping the wrapper closes the handle exactly once; closing the
    /// last handle to a kill-on-close job terminates every process assigned
    /// to it, including grandchildren the child spawned itself.
    #[derive(Debug)]
    pub struct JobObject {
        handle: HANDLE,
    }

    // SAFETY: kernel object handles are not thread-affine; a Job Object
    // handle created on one thread may be used and closed on another. The
    // wrapper never exposes the raw handle, and the handle is closed exactly
    // once (in Drop), so moving the wrapper across threads is sound.
    unsafe impl Send for JobObject {}

    impl JobObject {
        /// Create an anonymous Job Object configured to kill all assigned
        /// processes when its last handle closes.
        pub fn new_kill_on_close() -> Result<Self> {
            // SAFETY: CreateJobObjectW accepts null security attributes
            // (default security) and a null name (anonymous job); both are
            // documented as valid. The returned handle is immediately owned
            // by `job` below and closed exactly once via Drop.
            let handle = unsafe { CreateJobObjectW(None, PCWSTR::null()) }.map_err(|e| {
                PtyError::Internal {
                    context: format!("CreateJobObjectW failed: {e}"),
                }
            })?;

            // From here the handle is owned by `job`: any early return below
            // closes it via Drop, so partial construction cannot leak.
            let job = Self { handle };

            let info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION {
                BasicLimitInformation: JOBOBJECT_BASIC_LIMIT_INFORMATION {
                    LimitFlags: JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
                    ..Default::default()
                },
                ..Default::default()
            };
            // SAFETY: `job.handle` is a valid job handle owned by `job`; the
            // information pointer refers to a fully initialized (Default plus
            // explicit flags, no uninitialized padding reads by the callee)
            // JOBOBJECT_EXTENDED_LIMIT_INFORMATION that outlives the call,
            // and the length argument matches its size exactly.
            unsafe {
                SetInformationJobObject(
                    job.handle,
                    JobObjectExtendedLimitInformation,
                    (&raw const info).cast(),
                    std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
                )
            }
            .map_err(|e| PtyError::Internal {
                context: format!("SetInformationJobObject(KILL_ON_JOB_CLOSE) failed: {e}"),
            })?;

            Ok(job)
        }

        /// Assign the process identified by `pid` (and, transitively, all
        /// children it spawns afterwards) to this job.
        pub fn assign_pid(&self, pid: u32) -> Result<()> {
            // SAFETY: OpenProcess is called with the documented access
            // rights AssignProcessToJobObject requires (PROCESS_SET_QUOTA |
            // PROCESS_TERMINATE) and no handle inheritance. The returned
            // handle is closed below on every path.
            let process = unsafe { OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, false, pid) }
                .map_err(|e| PtyError::Internal {
                    context: format!("OpenProcess({pid}) for job assignment failed: {e}"),
                })?;

            // SAFETY: both handles are valid: the job handle lives for
            // `&self`, and the process handle was opened above and has not
            // been closed yet.
            let assign_result = unsafe { AssignProcessToJobObject(self.handle, process) };

            // SAFETY: `process` was opened above, is valid, is not stored
            // anywhere else, and is closed exactly once here.
            if let Err(e) = unsafe { CloseHandle(process) } {
                tracing::warn!(
                    error = %e,
                    pid,
                    "failed to close process handle after job assignment"
                );
            }

            assign_result.map_err(|e| PtyError::Internal {
                context: format!("AssignProcessToJobObject(pid {pid}) failed: {e}"),
            })
        }
    }

    impl Drop for JobObject {
        fn drop(&mut self) {
            // SAFETY: `handle` was created by CreateJobObjectW, has remained
            // valid for the lifetime of `self`, and Drop runs at most once,
            // so the handle is closed exactly once. Closing the last handle
            // to a KILL_ON_JOB_CLOSE job terminates every assigned process,
            // which is the intended kill semantics.
            if let Err(e) = unsafe { CloseHandle(self.handle) } {
                // No pane_id available at this layer; callers log job
                // failures with pane context (design Section 10).
                tracing::error!(error = %e, "failed to close job object handle");
            }
        }
    }
}

#[cfg(not(windows))]
mod stub {
    use crate::core::pty::error::Result;

    /// No-op stand-in for the Windows Job Object wrapper so cross-platform
    /// `cargo check` stays green. Only Windows is built and supported in
    /// this milestone (requirements Out of Scope).
    #[derive(Debug)]
    pub struct JobObject;

    impl JobObject {
        /// No-op: succeeds without creating any kernel object.
        pub fn new_kill_on_close() -> Result<Self> {
            Ok(Self)
        }

        /// No-op: ignores the pid.
        pub fn assign_pid(&self, _pid: u32) -> Result<()> {
            Ok(())
        }
    }
}

#[cfg(not(windows))]
pub use stub::JobObject;
#[cfg(windows)]
pub use windows_impl::JobObject;

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use crate::core::pty::error::PtyError;

    #[test]
    fn test_new_kill_on_close_creates_and_closes_job() {
        let job = JobObject::new_kill_on_close().expect("job creation should succeed");
        // Dropping (closing the handle) must not panic.
        drop(job);
    }

    #[test]
    fn test_assign_pid_fails_for_nonexistent_process() {
        let job = JobObject::new_kill_on_close().expect("job creation should succeed");
        // 0xFFFF_FFF0 is far beyond plausible live pid ranges; OpenProcess
        // must fail, exercising the Internal error path.
        let err = job
            .assign_pid(0xFFFF_FFF0)
            .expect_err("assignment to a bogus pid must fail");
        assert!(matches!(err, PtyError::Internal { .. }));
    }

    #[test]
    fn test_jobs_are_independent_handles() {
        let first = JobObject::new_kill_on_close().expect("first job");
        let second = JobObject::new_kill_on_close().expect("second job");
        // Closing one handle must not invalidate the other.
        drop(first);
        let err = second
            .assign_pid(0xFFFF_FFF0)
            .expect_err("bogus pid still fails on the surviving job");
        assert!(matches!(err, PtyError::Internal { .. }));
    }
}

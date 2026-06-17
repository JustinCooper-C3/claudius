pub mod browser;
pub mod db_test;
pub mod error;
pub mod greet;
pub mod pty;
pub mod settings;
pub mod skill;
pub mod startup;
pub mod template;

pub use error::CommandError;

#[cfg(test)]
mod tests {
    /// This test requires the Tauri runtime (WebView2 DLLs) and crashes with
    /// STATUS_ENTRYPOINT_NOT_FOUND (0xC0000139) when run via `cargo test`.
    /// Run via `cargo tauri test` instead, or use the generated bindings workflow.
    #[test]
    #[ignore = "requires Tauri runtime (WebView2 DLLs); run via `cargo tauri test`"]
    fn export_typescript_bindings() {
        use specta_typescript::Typescript;
        use tauri_specta::{collect_commands, Builder};

        // pty_spawn is excluded from collect_commands: its
        // `Channel<InvokeResponseBody>` parameter does not satisfy the
        // specta export bounds (InvokeResponseBody does not implement
        // specta::Type), per the documented fallback in the
        // pty-terminal-core design Section 9. pty_spawn still carries
        // #[specta::specta] (harmless on the lib target) and is registered
        // in `generate_handler!` regardless; its payload types are exported
        // explicitly via Builder::typ below so the bindings stay complete.
        let builder = Builder::<tauri::Wry>::new()
            .commands(collect_commands![
                super::greet::greet,
                super::db_test::test_sqlite,
                super::browser::list_projects,
                super::browser::list_sessions,
                super::browser::load_session,
                super::browser::update_project_group,
                super::browser::update_project_order,
                super::browser::create_group,
                super::browser::rename_group,
                super::browser::delete_group,
                super::browser::rename_project,
                super::browser::hide_project,
                super::browser::bulk_update_projects,
                super::skill::discover_slash_commands,
                super::pty::pty_write,
                super::pty::pty_resize,
                super::pty::pty_kill,
                super::pty::pty_pause,
                super::pty::pty_resume,
            ])
            .typ::<claudius_core::core::pty::PaneId>()
            .typ::<claudius_core::core::pty::SpawnConfig>()
            .typ::<claudius_core::core::pty::ExitInfo>();

        builder
            .export(Typescript::default(), "../src/types/generated/bindings.ts")
            .expect("failed to export typescript bindings");
    }
}

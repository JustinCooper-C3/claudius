// # Test Strategy
//
// The `claudius` crate (this crate) links WebView2 DLLs via its `cdylib` crate type,
// which causes `cargo test -p claudius` to crash with STATUS_ENTRYPOINT_NOT_FOUND
// (0xC0000139) on Windows. This is a PE loader issue, not a code bug.
//
// All testable code has been moved to `claudius-core`:
// - CommandError and its serialization tests -> claudius-core::commands::error
// - SQLite connectivity test -> claudius-core::commands::db
// - Core/shared tests (18 tests) -> claudius-core::core / claudius-core::shared
//
// Run tests with: `cargo test -p claudius-core` (21 tests)
// Or equivalently: `cargo test --workspace --exclude claudius`
//
// The specta TypeScript export test remains here but is marked #[ignore] and cannot
// run via `cargo test` regardless. Use `cargo tauri test` for Tauri-integrated tests.

#![deny(unsafe_code)]

use std::sync::Arc;

use clap::Parser;
use claudius_core::core::browser::{ProjectRegistry, ProjectSource};
use claudius_core::core::config::loader::load_config;
use claudius_core::core::pty::PtyManager;
use claudius_core::core::settings::Settings;
use claudius_core::core::template::{TemplateInstantiator, TemplateStore};
use claudius_core::features::browser::registry::merge_discoveries;
use claudius_core::features::browser::{FsProjectSource, JsonProjectRegistry};
use claudius_core::features::pty::PaneRegistry;
use claudius_core::features::settings::SqliteSettings;
use claudius_core::features::startup::StartupOrchestrator;
use claudius_core::features::template::instantiator::ConfigDirInstantiator;
use claudius_core::features::template::json_store::JsonTemplateStore;
use tauri::{Emitter, Listener, Manager};

pub mod commands;
pub mod events;
pub mod tracing_init;

// Re-export core for downstream convenience
pub use claudius_core;

/// CLI arguments for Claudius (ADR-012).
///
/// Parsed at startup before Tauri builder construction.
/// Flags are consumed during setup — not stored in managed state.
#[derive(Parser, Debug)]
#[command(name = "claudius", about = "AI-powered coding assistant")]
struct CliArgs {
    /// Delete cached project registry and rebuild from scratch.
    /// Discards user customizations (groups, renames, pins).
    #[arg(long)]
    reset_registry: bool,
}

pub fn run() {
    // Parse CLI args first — fall back to defaults on error so the GUI always launches.
    let args = CliArgs::try_parse().unwrap_or(CliArgs {
        reset_registry: false,
    });

    let t0 = std::time::Instant::now();

    // Load configuration (project-dir = None -> compiled defaults)
    let config = load_config(None).unwrap_or_default();

    // Initialize tracing/logging subscriber
    tracing_init::init_tracing(&config.logging);
    tracing::info!(
        elapsed_ms = t0.elapsed().as_millis(),
        "config + tracing initialized"
    );

    // Create the browser subsystem (project source + registry + archive)
    let project_source: Arc<dyn ProjectSource> = Arc::new(FsProjectSource::new());
    let project_registry: Arc<dyn ProjectRegistry> = Arc::new(JsonProjectRegistry::new());
    // Create the template subsystem
    let claudius_dir = dirs::home_dir()
        .map(|h| h.join(".claudius"))
        .unwrap_or_else(|| std::path::PathBuf::from(".claudius"));
    let template_store: Arc<dyn TemplateStore> = Arc::new(JsonTemplateStore::new(claudius_dir));
    let home_dir = dirs::home_dir().unwrap_or_else(|| std::path::PathBuf::from("."));
    let template_instantiator: Arc<dyn TemplateInstantiator> =
        Arc::new(ConfigDirInstantiator::new(template_store.clone(), home_dir));

    // Create the settings subsystem (generic key-value persistence)
    let settings_db_path = dirs::home_dir()
        .map(|h| h.join(".claudius"))
        .unwrap_or_else(|| std::path::PathBuf::from(".claudius"))
        .join("claudius.db");
    let settings: Arc<dyn Settings> = Arc::new(
        SqliteSettings::new(settings_db_path.clone())
            .unwrap_or_else(|e| {
                tracing::error!(error = %e, path = ?settings_db_path, "failed to open settings database, using fallback");
                // Fallback: in-memory settings (won't persist across restarts)
                panic!("settings database initialization failed: {e}");
            }),
    );

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_window_state::Builder::new().build())
        .manage(project_source.clone())
        .manage(project_registry.clone())
        .manage(template_store)
        .manage(template_instantiator)
        .manage(settings)
        .setup(move |app| {
            tracing::info!(elapsed_ms = t0.elapsed().as_millis(), "tauri setup() entered");
            let handle = app.handle().clone();

            // Show the window once the frontend signals it has rendered.
            // Window starts hidden (visible:false in tauri.conf.json) to
            // avoid a blank frame while WebView2/Vite initializes.
            // The frontend emits 'claudius:splash-ready' from index.html
            // as soon as the splash DOM is painted.
            if let Some(window) = app.get_webview_window("main") {
                let w = window.clone();
                let handle_for_show = handle.clone();
                handle_for_show.listen("claudius:splash-ready", move |_| {
                    let _ = w.show();
                });
                // Safety timeout — show window after 5s even if signal never arrives
                let w2 = app.get_webview_window("main").unwrap();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_secs(5)).await;
                    if !w2.is_visible().unwrap_or(true) {
                        tracing::warn!("splash-ready signal not received after 5s, showing window anyway");
                        let _ = w2.show();
                    }
                });
            }

            // ---------------------------------------------------------------
            // PTY subsystem: pane registry managed as Arc<dyn PtyManager>
            // (pty-terminal-core design Section 9). Setup runs before any
            // command can fire, so State resolution is safe.
            // ---------------------------------------------------------------
            let exit_notifier = Arc::new(commands::pty::TauriExitNotifier::new(handle.clone()));
            let pty_manager: Arc<dyn PtyManager> = Arc::new(PaneRegistry::new(exit_notifier));
            app.manage(pty_manager);
            tracing::info!(
                elapsed_ms = t0.elapsed().as_millis(),
                "pty pane registry managed"
            );

            // ---------------------------------------------------------------
            // Startup orchestrator: tracks loading activities for the splash
            // ---------------------------------------------------------------
            let emitter = commands::startup::TauriEmitter::new(handle.clone());
            let orchestrator = StartupOrchestrator::new(Box::new(emitter));

            // Register all startup activities.
            // Config and tracing already completed synchronously above, so
            // register them as pre-completed. The frontend will see them as
            // "completed" on initial query via get_startup_status.
            orchestrator
                .register("load-config", "Loading configuration...")
                .register("init-logging", "Initializing logging...")
                .register("discover-projects", "Discovering projects...")
                .register("load-registry", "Loading project registry...");

            // Mark synchronous activities as already completed
            let _ = orchestrator.start("load-config");
            let _ = orchestrator.complete("load-config");
            let _ = orchestrator.start("init-logging");
            let _ = orchestrator.complete("init-logging");

            let orchestrator = Arc::new(orchestrator);
            app.manage(orchestrator.clone());
            tracing::info!(elapsed_ms = t0.elapsed().as_millis(), "orchestrator ready, spawning bg discovery");

            // Spawn background project discovery and migration
            let bg_source = project_source.clone();
            let bg_registry = project_registry.clone();
            let bg_handle = handle.clone();
            let bg_orch = orchestrator.clone();
            let reset_registry = args.reset_registry;

            // Get the webview window for updating the HTML splash ticker
            // before Vue has mounted (Vite dev server can take 5-10s)
            let splash_window = app.get_webview_window("main");

            tauri::async_runtime::spawn(async move {
                /// Update the HTML splash ticker text via webview eval.
                /// Safe to call even after Vue removes the splash element.
                fn update_splash(window: &Option<tauri::WebviewWindow>, text: &str) {
                    if let Some(w) = window {
                        let escaped = text.replace('\'', "\\'");
                        let js = format!(
                            "(() => {{ const el = document.getElementById('splash-label'); if (el) el.textContent = '{}'; }})()",
                            escaped
                        );
                        let _ = w.eval(&js);
                    }
                }

                // 1. Start discovery activity
                let _ = bg_orch.start("discover-projects");
                update_splash(&splash_window, "Discovering projects...");

                // 2. Bootstrap ~/.claudius/ directory
                if let Err(e) = bg_registry.bootstrap().await {
                    tracing::error!(error = %e, "failed to bootstrap .claudius directory");
                    let _ = bg_orch.fail("discover-projects");
                    let _ = bg_orch.fail("load-registry");
                    bg_orch.finish();
                    return;
                }

                // 3. Discover projects from ~/.claude/
                let discovered = match bg_source.discover_projects().await {
                    Ok(projects) => projects,
                    Err(e) => {
                        tracing::error!(error = %e, "failed to discover projects");
                        let _ = bg_orch.fail("discover-projects");
                        let _ = bg_orch.fail("load-registry");
                        bg_orch.finish();
                        return;
                    }
                };

                let count = discovered.len();
                let _ = bg_orch.update("discover-projects", &format!("{count} found"));
                let _ = bg_orch.complete("discover-projects");
                update_splash(&splash_window, &format!("{count} projects found, loading registry..."));

                // 4. Load existing registry and merge
                let _ = bg_orch.start("load-registry");
                let existing = if reset_registry {
                    tracing::info!("--reset-registry: discarding cached registry, rebuilding from scratch");
                    Default::default()
                } else {
                    bg_registry.load().await.unwrap_or_default()
                };
                let merged = merge_discoveries(&existing, &discovered);

                // 5. Save merged registry
                if let Err(e) = bg_registry.save(&merged).await {
                    tracing::error!(error = %e, "failed to save merged project registry");
                    let _ = bg_orch.fail("load-registry");
                    bg_orch.finish();
                    return;
                }

                let _ = bg_orch.complete("load-registry");
                bg_orch.finish();
                update_splash(&splash_window, "Loading interface...");

                // 6. Notify frontend (existing event for browser store)
                let count = merged.projects.len();
                tracing::info!(count, "background project discovery complete");
                if let Err(e) = bg_handle.emit(
                    events::BROWSER_PROJECTS_UPDATED,
                    serde_json::json!({ "project_count": count }),
                ) {
                    tracing::warn!(error = %e, "failed to emit browser projects updated event");
                }
            });

            handle.listen(events::LOG_ENTRY, move |event: tauri::Event| {
                if let Ok(entry) =
                    serde_json::from_str::<tracing_init::FrontendLogEntry>(event.payload())
                {
                    match entry.level.as_str() {
                        "error" => tracing::error!(target: "frontend", module = %entry.module, fields = ?entry.fields, "{}", entry.message),
                        "warn"  => tracing::warn!(target: "frontend", module = %entry.module, fields = ?entry.fields, "{}", entry.message),
                        "info"  => tracing::info!(target: "frontend", module = %entry.module, fields = ?entry.fields, "{}", entry.message),
                        _       => tracing::debug!(target: "frontend", module = %entry.module, fields = ?entry.fields, "{}", entry.message),
                    }
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::greet::greet,
            commands::db_test::test_sqlite,
            commands::browser::list_projects,
            commands::browser::list_sessions,
            commands::browser::load_session,
            commands::browser::load_session_page,
            commands::browser::update_project_group,
            commands::browser::update_project_order,
            commands::browser::create_group,
            commands::browser::rename_group,
            commands::browser::delete_group,
            commands::browser::reorder_groups,
            commands::browser::update_group_appearance,
            commands::browser::rename_project,
            commands::browser::hide_project,
            commands::browser::archive_project,
            commands::browser::restore_project,
            commands::browser::delete_project,
            commands::browser::relocate_project,
            commands::browser::list_stale_projects,
            commands::browser::bulk_update_projects,
            commands::browser::update_sort_preference,
            commands::browser::read_tasks,
            commands::startup::get_startup_status,
            commands::template::list_templates,
            commands::template::get_template,
            commands::template::create_template,
            commands::template::update_template,
            commands::template::delete_template,
            commands::template::duplicate_template,
            commands::template::instantiate_template,
            commands::settings::get_setting,
            commands::settings::save_setting,
            commands::skill::discover_slash_commands,
            commands::pty::pty_spawn,
            commands::pty::pty_write,
            commands::pty::pty_resize,
            commands::pty::pty_kill,
            commands::pty::pty_pause,
            commands::pty::pty_resume,
        ])
        .build(tauri::generate_context!())
        .expect("error building claudius")
        .run(|app_handle, event| {
            if let tauri::RunEvent::Exit = event {
                // Tear down every PTY pane (Job Object close, drain-then-close
                // ConPTY teardown) so app exit leaves no orphaned claude/node/
                // conhost/OpenConsole process trees (R-005.5). Blocking call:
                // we are in the exit handler, mirroring the pattern the
                // provider shutdown_all hook used before the terminal pivot.
                tracing::info!("app exit: killing all pty panes");
                let manager = app_handle.state::<Arc<dyn PtyManager>>().inner().clone();
                tauri::async_runtime::block_on(async move {
                    manager.kill_all().await;
                });
            }
        });
}

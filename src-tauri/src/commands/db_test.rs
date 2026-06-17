use tracing::instrument;

use super::error::CommandError;

/// Run SQLite connectivity test: open in-memory DB, create table, insert, query.
pub fn run_sqlite_test() -> std::result::Result<String, rusqlite::Error> {
    let conn = rusqlite::Connection::open_in_memory()?;
    conn.execute(
        "CREATE TABLE test (id INTEGER PRIMARY KEY, value TEXT NOT NULL)",
        [],
    )?;
    conn.execute("INSERT INTO test (value) VALUES (?1)", ["claudius"])?;
    let value: String =
        conn.query_row("SELECT value FROM test WHERE id = 1", [], |row| row.get(0))?;
    Ok(value)
}

#[instrument(name = "cmd::test_sqlite")]
#[tauri::command]
#[specta::specta]
pub fn test_sqlite() -> Result<String, CommandError> {
    run_sqlite_test().map_err(|_e| CommandError {
        code: "INTERNAL_ERROR".into(),
        message: "SQLite test failed".into(),
        details: None,
    })
}

// Note: The sqlite_connectivity_test has been moved to claudius-core (commands/db.rs)
// so it can run without WebView2 DLL linkage. See T-004 in specs/20260306-skeleton-fixes.

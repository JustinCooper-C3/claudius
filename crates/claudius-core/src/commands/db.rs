/// Run SQLite connectivity test: open in-memory DB, create table, insert, query.
/// This is a standalone utility with no Tauri dependency, kept in claudius-core
/// so it can be tested without the WebView2 DLL linkage.
#[cfg(test)]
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sqlite_connectivity_test() {
        let result = run_sqlite_test().unwrap();
        assert_eq!(result, "claudius");
    }
}

use tracing::instrument;

use super::error::CommandError;

#[instrument(name = "cmd::greet", fields(name = %name))]
#[tauri::command]
#[specta::specta]
pub fn greet(name: String) -> Result<String, CommandError> {
    Ok(format!("Hello from Claudius, {}!", name))
}

// The independently signed fork must not install the upstream application.
#[tauri::command]
pub async fn check_for_update() -> Result<Option<String>, String> {
    Ok(None)
}

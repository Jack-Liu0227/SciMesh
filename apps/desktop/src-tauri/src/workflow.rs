use crate::env_of;
use tauri::AppHandle;

#[tauri::command]
pub async fn workflow_request(
    app: AppHandle,
    operation: String,
    input: serde_json::Value,
    workspace: Option<String>,
) -> Result<serde_json::Value, String> {
    let env = env_of(&app);
    crate::run_blocking(move || {
        osd_core::workflow_runtime::api(&env, workspace.as_deref(), &operation, input)
    })
    .await
}

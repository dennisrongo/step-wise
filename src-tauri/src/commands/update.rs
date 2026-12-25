use std::sync::Arc;

use tauri::{AppHandle, State};

use crate::notes::{self, Notes};
use crate::update::{self, Problem, UpdateStatus, Updates};

#[tauri::command]
pub fn update_status(updates: State<'_, Arc<Updates>>) -> UpdateStatus {
    updates.status()
}

/// Look for a new version now. Unlike the automatic look, this reports failures.
#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<UpdateStatus, Problem> {
    update::look(&app).await
}

/// The new version, or that this one is new, has been shown.
#[tauri::command]
pub async fn update_seen(app: AppHandle) -> Result<(), String> {
    update::seen(&app).await
}

/// Progress and failures arrive as `update-status` events.
#[tauri::command]
pub async fn update_download(app: AppHandle) {
    update::download(&app).await;
}

/// Restarts into the new version; a failure arrives as an `update-status` event.
#[tauri::command]
pub async fn update_install(app: AppHandle) {
    update::install(&app).await;
}

/// What the running version brought.
#[tauri::command]
pub fn whats_new() -> Notes {
    notes::current()
}

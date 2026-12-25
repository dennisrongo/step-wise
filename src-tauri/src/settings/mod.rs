// Persisted settings. The OAuth refresh token is stored as an encrypted blob,
// never plaintext. JSON keys are camelCase to match the frontend.
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::encryption::EncryptedSecret;
use crate::storage;

const SETTINGS_FILE: &str = "settings.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// Google Health OAuth refresh token, AES-256-GCM encrypted at rest.
    pub google_refresh_token: Option<EncryptedSecret>,
    /// Last successful sync, RFC 3339. Drives the "Synced N min ago" stamp.
    pub last_synced_at: Option<String>,
    /// Manual theme override: "light" | "dark" | null (follow system).
    pub theme: Option<String>,
    /// Register the app to launch automatically at login. A menu-bar app is
    /// expected to persist, so this defaults on.
    pub launch_on_startup: bool,
    /// The newest version whose update has been shown to the user.
    pub offered_update: Option<String>,
    /// The version that ran last, to notice the first start of a new one.
    pub last_version: Option<String>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            google_refresh_token: None,
            last_synced_at: None,
            theme: None,
            launch_on_startup: true,
            offered_update: None,
            last_version: None,
        }
    }
}

impl Settings {
    pub fn load(app: &AppHandle) -> Result<Self, String> {
        let path = storage::storage_path(app, SETTINGS_FILE)?;
        Ok(storage::load_json::<Settings>(&path)?.unwrap_or_default())
    }

    /// Remember which version runs, and say whether it is new to someone who
    /// already used the app. Versions up to 0.2.0 didn't write `last_version`.
    pub fn note_version(&mut self, current: &str) -> bool {
        let known = self.last_version.is_some() || self.last_synced_at.is_some();
        let changed = self.last_version.as_deref() != Some(current);
        self.last_version = Some(current.to_string());
        known && changed
    }

    pub fn save(&self, app: &AppHandle) -> Result<(), String> {
        let path = storage::storage_path(app, SETTINGS_FILE)?;
        storage::save_json(&path, self)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn notices_the_first_start_of_a_new_version() {
        let mut fresh = Settings::default();
        assert!(!fresh.note_version("0.3.0"), "a first install is no update");
        assert!(!fresh.note_version("0.3.0"));
        assert!(fresh.note_version("0.3.1"));
        assert!(!fresh.note_version("0.3.1"), "only once");

        let mut from_0_2: Settings =
            serde_json::from_str(r#"{"lastSyncedAt":"2026-06-21T17:54:21Z"}"#).unwrap();
        assert!(from_0_2.note_version("0.3.0"));
    }
}

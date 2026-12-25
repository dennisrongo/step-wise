use std::process::Command;

use tauri_plugin_autostart::ManagerExt;

use super::traits::{LoginEntry, LoginItem, MachineIdentifier};

pub struct Platform;

impl MachineIdentifier for Platform {
    fn machine_id(&self) -> String {
        if let Ok(out) = Command::new("ioreg")
            .args(["-rd1", "-c", "IOPlatformExpertDevice"])
            .output()
        {
            let text = String::from_utf8_lossy(&out.stdout);
            for line in text.lines() {
                if line.contains("IOPlatformUUID") {
                    if let Some(start) = line.find("= \"") {
                        let rest = &line[start + 3..];
                        if let Some(end) = rest.find('"') {
                            return rest[..end].to_string();
                        }
                    }
                }
            }
        }
        "stepwise-macos-fallback".to_string()
    }
}

/// A LaunchAgent plist in `~/Library/LaunchAgents`, written by the autostart
/// plugin. Switching the item off in System Settings is kept by macOS itself and
/// survives a re-register, so there's no "disabled" state to report here.
impl LoginItem for Platform {
    fn entry(&self, app: &tauri::AppHandle) -> LoginEntry {
        match app.autolaunch().is_enabled() {
            Ok(true) => LoginEntry::Active,
            _ => LoginEntry::Missing,
        }
    }

    fn register(&self, app: &tauri::AppHandle) -> Result<(), String> {
        app.autolaunch().enable().map_err(|e| e.to_string())
    }

    fn unregister(&self, app: &tauri::AppHandle) -> Result<(), String> {
        app.autolaunch().disable().map_err(|e| e.to_string())
    }
}

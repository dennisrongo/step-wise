pub mod traits;

use traits::{LoginItem, MachineIdentifier};

pub use traits::LoginEntry;

#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "windows")]
mod windows;
#[cfg(target_os = "linux")]
mod linux;

#[cfg(target_os = "macos")]
use macos::Platform;
#[cfg(target_os = "windows")]
use windows::Platform;
#[cfg(target_os = "linux")]
use linux::Platform;

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
struct Platform;
#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
impl MachineIdentifier for Platform {
    fn machine_id(&self) -> String {
        "stepwise-generic-machine".to_string()
    }
}
#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
impl LoginItem for Platform {
    fn entry(&self, _app: &tauri::AppHandle) -> LoginEntry {
        LoginEntry::Missing
    }
    fn register(&self, _app: &tauri::AppHandle) -> Result<(), String> {
        Err("launch at login isn't supported on this system".to_string())
    }
    fn unregister(&self, _app: &tauri::AppHandle) -> Result<(), String> {
        Ok(())
    }
}

/// A stable machine id for the current OS, used to bind encrypted secrets.
pub fn machine_id() -> String {
    Platform.machine_id()
}

/// The OS's view of the launch-at-login entry.
pub fn login_entry(app: &tauri::AppHandle) -> LoginEntry {
    Platform.entry(app)
}

/// Add (or refresh) the launch-at-login entry for the running binary.
pub fn register_login_item(app: &tauri::AppHandle) -> Result<(), String> {
    Platform.register(app)
}

/// Remove the launch-at-login entry; fine if there is none.
pub fn unregister_login_item(app: &tauri::AppHandle) -> Result<(), String> {
    Platform.unregister(app)
}

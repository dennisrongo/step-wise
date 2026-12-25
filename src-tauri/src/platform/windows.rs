use tauri_plugin_autostart::ManagerExt;
use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
use winreg::RegKey;

use super::traits::{LoginEntry, LoginItem, MachineIdentifier};

const RUN_KEY: &str = "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run";
/// Where Task Manager and Settings > Apps > Startup record their on/off switch.
const STARTUP_APPROVED_KEY: &str =
    "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run";

pub struct Platform;

impl MachineIdentifier for Platform {
    fn machine_id(&self) -> String {
        // Read MachineGuid from the registry. This avoids spawning any child
        // process (so no console window flashes on startup, which `wmic.exe`
        // was doing) and works on all supported Windows versions — including
        // Windows 11 builds where `wmic.exe` has been removed entirely.
        //
        // NOTE: this value differs from the old `wmic csproduct uuid`, so any
        // refresh token encrypted against the old id will fail to decrypt and
        // the user will be asked to sign in again once.
        let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
        if let Ok(key) = hklm.open_subkey("SOFTWARE\\Microsoft\\Cryptography") {
            if let Ok(guid) = key.get_value::<String, _>("MachineGuid") {
                let trimmed = guid.trim();
                if !trimmed.is_empty() {
                    return trimmed.to_string();
                }
            }
        }
        "stepwise-windows-fallback".to_string()
    }
}

/// The `HKCU\…\Run` value, written by the autostart plugin.
impl LoginItem for Platform {
    fn entry(&self, app: &tauri::AppHandle) -> LoginEntry {
        let name = &app.package_info().name;
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let registered = hkcu
            .open_subkey(RUN_KEY)
            .is_ok_and(|key| key.get_raw_value(name).is_ok());
        let approval = hkcu
            .open_subkey(STARTUP_APPROVED_KEY)
            .and_then(|key| key.get_raw_value(name))
            .ok();
        entry_from(registered, approval.as_ref().map(|v| v.bytes.as_slice()))
    }

    fn register(&self, app: &tauri::AppHandle) -> Result<(), String> {
        app.autolaunch().enable().map_err(|e| e.to_string())
    }

    fn unregister(&self, app: &tauri::AppHandle) -> Result<(), String> {
        // The plugin errors when the value is already gone.
        if self.entry(app) == LoginEntry::Missing {
            return Ok(());
        }
        app.autolaunch().disable().map_err(|e| e.to_string())
    }
}

/// `approval` is the StartupApproved blob: the low bit of its first byte is set
/// when the user switched the entry off. No blob means it was never touched.
fn entry_from(registered: bool, approval: Option<&[u8]>) -> LoginEntry {
    if !registered {
        return LoginEntry::Missing;
    }
    match approval.and_then(|bytes| bytes.first()) {
        Some(flag) if flag & 1 == 1 => LoginEntry::DisabledByUser,
        _ => LoginEntry::Active,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_task_manager_switch() {
        assert_eq!(entry_from(false, None), LoginEntry::Missing);
        assert_eq!(entry_from(false, Some(&[2, 0, 0])), LoginEntry::Missing);
        assert_eq!(entry_from(true, None), LoginEntry::Active);
        assert_eq!(entry_from(true, Some(&[2, 0, 0])), LoginEntry::Active);
        assert_eq!(
            entry_from(true, Some(&[3, 0, 0])),
            LoginEntry::DisabledByUser
        );
    }
}

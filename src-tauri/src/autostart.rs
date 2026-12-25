//! Launch at login. The user can flip this in two places — Settings here, or the
//! OS's own startup list — so the saved preference and the OS entry are
//! reconciled instead of one blindly overwriting the other.
use tauri::AppHandle;

use crate::platform::{self, LoginEntry};

/// Passed by the Linux autostart entry so a login launch stays quietly in the
/// tray, while a launch from the app menu opens the panel (see `lib.rs`).
pub const AUTOSTART_ARG: &str = "--autostart";

/// The setting as it really stands: an existing OS entry wins over the saved
/// preference, and with no entry the saved preference applies.
fn effective(saved: bool, entry: LoginEntry) -> bool {
    match entry {
        LoginEntry::Active => true,
        LoginEntry::DisabledByUser => false,
        LoginEntry::Missing => saved,
    }
}

/// The current state, for the Settings toggle.
///
/// Dev builds never touch the OS (here or below): `tauri dev` runs the binary
/// straight out of `target/debug`, and registering that throwaway path would
/// launch a stale binary at the next login.
pub fn current(app: &AppHandle, saved: bool) -> bool {
    if tauri::is_dev() {
        return saved;
    }
    effective(saved, platform::login_entry(app))
}

/// Apply an explicit choice from Settings.
pub fn set(app: &AppHandle, enabled: bool) -> Result<(), String> {
    if tauri::is_dev() {
        return Ok(());
    }
    if enabled {
        platform::register_login_item(app)
    } else {
        platform::unregister_login_item(app)
    }
}

/// Reconcile at startup and return the preference to save. Re-registering an
/// active entry keeps its path right after the app has moved or been updated;
/// an entry the user switched off in the OS is left alone.
pub fn sync(app: &AppHandle, saved: bool) -> Result<bool, String> {
    let enabled = current(app, saved);
    if enabled {
        set(app, true)?;
    }
    Ok(enabled)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn os_entry_wins_over_the_saved_preference() {
        for saved in [true, false] {
            assert!(effective(saved, LoginEntry::Active));
            assert!(!effective(saved, LoginEntry::DisabledByUser));
            assert_eq!(effective(saved, LoginEntry::Missing), saved);
        }
    }
}

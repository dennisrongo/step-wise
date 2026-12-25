/// Platform abstraction for a stable, machine-specific identifier. Only the
/// per-OS modules under `platform/` contain `cfg(target_os)` code; the rest of
/// the app goes through this trait.
pub trait MachineIdentifier {
    fn machine_id(&self) -> String;
}

/// What the OS currently says about Stepwise's launch-at-login entry.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LoginEntry {
    /// Nothing registered.
    Missing,
    /// Registered, and the OS will launch it.
    Active,
    /// Registered, but switched off from outside the app (Windows Task Manager,
    /// GNOME Tweaks, …).
    DisabledByUser,
}

/// Launch-at-login registration. The entry is keyed by the app's product name.
pub trait LoginItem {
    fn entry(&self, app: &tauri::AppHandle) -> LoginEntry;
    fn register(&self, app: &tauri::AppHandle) -> Result<(), String>;
    /// Must succeed when nothing is registered.
    fn unregister(&self, app: &tauri::AppHandle) -> Result<(), String>;
}

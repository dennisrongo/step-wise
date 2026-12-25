use std::path::{Path, PathBuf};

use super::traits::{LoginEntry, LoginItem, MachineIdentifier};
use crate::autostart::AUTOSTART_ARG;

pub struct Platform;

impl MachineIdentifier for Platform {
    fn machine_id(&self) -> String {
        for path in ["/etc/machine-id", "/var/lib/dbus/machine-id"] {
            if let Ok(contents) = std::fs::read_to_string(path) {
                let trimmed = contents.trim();
                if !trimmed.is_empty() {
                    return trimmed.to_string();
                }
            }
        }
        "stepwise-linux-fallback".to_string()
    }
}

/// An XDG autostart entry (`~/.config/autostart/Stepwise.desktop`), honoured by
/// GNOME, KDE, Xfce, Cinnamon and the rest. Written here rather than through the
/// autostart plugin, which leaves the `Exec` path unquoted (so any path with a
/// space never launches) and ignores `XDG_CONFIG_HOME`.
impl LoginItem for Platform {
    fn entry(&self, app: &tauri::AppHandle) -> LoginEntry {
        match entry_path(app) {
            Ok(path) => read_entry(&path),
            Err(_) => LoginEntry::Missing,
        }
    }

    fn register(&self, app: &tauri::AppHandle) -> Result<(), String> {
        let path = entry_path(app)?;
        let name = &app.package_info().name;
        write_entry(&path, name, &launch_target(app)?).map_err(|e| e.to_string())
    }

    fn unregister(&self, app: &tauri::AppHandle) -> Result<(), String> {
        remove_entry(&entry_path(app)?).map_err(|e| e.to_string())
    }
}

fn entry_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let config = dirs::config_dir().ok_or("no config directory for this user")?;
    Ok(config
        .join("autostart")
        .join(format!("{}.desktop", app.package_info().name)))
}

/// An AppImage runs from a temporary mount that is gone at the next login, so
/// the entry has to point at the .AppImage file itself.
fn launch_target(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    use tauri::Manager;
    match app.env().appimage {
        Some(appimage) => Ok(PathBuf::from(appimage)),
        None => std::env::current_exe().map_err(|e| e.to_string()),
    }
}

fn read_entry(path: &Path) -> LoginEntry {
    let Ok(contents) = std::fs::read_to_string(path) else {
        return LoginEntry::Missing;
    };
    let switched_off = contents.lines().any(|line| {
        let mut parts = line.splitn(2, '=').map(str::trim);
        matches!(
            (parts.next(), parts.next()),
            (Some("Hidden"), Some("true")) | (Some("X-GNOME-Autostart-enabled"), Some("false"))
        )
    });
    if switched_off {
        LoginEntry::DisabledByUser
    } else {
        LoginEntry::Active
    }
}

fn write_entry(path: &Path, name: &str, target: &Path) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let exec = quote_exec(&target.to_string_lossy());
    std::fs::write(
        path,
        format!(
            "[Desktop Entry]\n\
             Type=Application\n\
             Version=1.0\n\
             Name={name}\n\
             Comment=Start {name} in the system tray\n\
             Exec={exec} {AUTOSTART_ARG}\n\
             Terminal=false\n\
             StartupNotify=false\n\
             X-GNOME-Autostart-enabled=true\n"
        ),
    )
}

fn remove_entry(path: &Path) -> std::io::Result<()> {
    match std::fs::remove_file(path) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e),
        _ => Ok(()),
    }
}

/// Quote one `Exec` argument per the Desktop Entry spec. A backslash is escaped
/// twice: once for the quoted argument, once for the value as a whole.
fn quote_exec(arg: &str) -> String {
    let mut out = String::from("\"");
    for c in arg.chars() {
        match c {
            '\\' => out.push_str("\\\\\\\\"),
            '"' | '`' | '$' => {
                out.push_str("\\\\");
                out.push(c);
            }
            '%' => out.push_str("%%"),
            _ => out.push(c),
        }
    }
    out.push('"');
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn entry_round_trips() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("autostart/Stepwise.desktop");
        assert_eq!(read_entry(&path), LoginEntry::Missing);

        write_entry(
            &path,
            "Stepwise",
            Path::new("/home/me/My Apps/Stepwise.AppImage"),
        )
        .unwrap();
        assert_eq!(read_entry(&path), LoginEntry::Active);
        let contents = std::fs::read_to_string(&path).unwrap();
        assert!(contents.contains("Exec=\"/home/me/My Apps/Stepwise.AppImage\" --autostart\n"));

        remove_entry(&path).unwrap();
        assert_eq!(read_entry(&path), LoginEntry::Missing);
        remove_entry(&path).expect("removing a missing entry is fine");
    }

    #[test]
    fn respects_an_entry_switched_off_by_the_desktop() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("Stepwise.desktop");
        for off in ["Hidden=true", "X-GNOME-Autostart-enabled=false"] {
            std::fs::write(&path, format!("[Desktop Entry]\nExec=stepwise\n{off}\n")).unwrap();
            assert_eq!(read_entry(&path), LoginEntry::DisabledByUser, "{off}");
        }
    }

    #[test]
    fn exec_quoting_follows_the_spec() {
        assert_eq!(quote_exec("/usr/bin/stepwise"), r#""/usr/bin/stepwise""#);
        assert_eq!(quote_exec("/a b/100%"), r#""/a b/100%%""#);
        assert_eq!(quote_exec("/a$b"), r#""/a\\$b""#);
        assert_eq!(quote_exec(r"/a\b"), r#""/a\\\\b""#);
    }
}

pub mod autostart;
pub mod commands;
pub mod encryption;
pub mod error;
pub mod health;
pub mod notes;
pub mod oauth;
pub mod platform;
pub mod settings;
pub mod state;
pub mod storage;
pub mod tray;
pub mod update;

use std::sync::Arc;
use std::time::Duration;

use tauri::{Manager, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_autostart::MacosLauncher;
use tokio::sync::Mutex;

use state::AppState;

pub fn run() {
    // Load .env (dev convenience) before reading GOOGLE_CLIENT_ID / SECRET.
    let _ = dotenvy::dotenv();
    init_tracing();

    tauri::Builder::default()
        // Single-instance must be registered first: a second launch focuses
        // the existing panel instead of starting a rival process.
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            tray::show_main(app, None);
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec![]),
        ))
        .invoke_handler(tauri::generate_handler![
            commands::get_sync_status,
            commands::connect_google_health,
            commands::disconnect,
            commands::refresh_now,
            commands::get_week_summary,
            commands::get_day_summary,
            commands::app_version,
            commands::fit_tray_window,
            commands::get_launch_on_startup,
            commands::set_launch_on_startup,
            commands::update_status,
            commands::update_check,
            commands::update_seen,
            commands::update_download,
            commands::update_install,
            commands::whats_new,
        ])
        // Alt+F4 (or the window manager's close) would destroy a tray window and
        // leave nothing for the tray icon to open again; hide it instead.
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .setup(|app| {
            let demo = std::env::var("STEPWISE_DEMO")
                .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
                .unwrap_or(false);
            let mut settings = settings::Settings::load(app.handle()).unwrap_or_default();

            let version = app.package_info().version.to_string();
            let mut unsaved = settings.last_version.as_deref() != Some(&version);
            let updated = settings.note_version(&version);

            // Launch at login defaults on (a menu-bar app is expected to
            // persist), but a switch flipped in the OS's startup list wins.
            match autostart::sync(app.handle(), settings.launch_on_startup) {
                Ok(enabled) if enabled != settings.launch_on_startup => {
                    settings.launch_on_startup = enabled;
                    unsaved = true;
                }
                Ok(_) => {}
                Err(e) => tracing::warn!("failed to sync launch-at-login: {e}"),
            }
            if unsaved {
                if let Err(e) = settings.save(app.handle()) {
                    tracing::warn!("failed to save settings: {e}");
                }
            }
            app.manage(Mutex::new(AppState::new(settings, demo)));

            tray::create_tray(app.handle())?;

            app.manage(Arc::new(update::Updates::new(app.handle(), updated)));

            // Only now ("create": false in tauri.conf.json): the page asks for
            // the state above as soon as it loads.
            let panel = &app.config().app.windows[0];
            WebviewWindowBuilder::from_config(app.handle(), panel)?.build()?;

            update::watch(app.handle().clone());
            // Someone who just updated should see the app come back. The tray
            // icon needs a moment before it knows where it is.
            if updated {
                let app = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(Duration::from_millis(700)).await;
                    tray::show_main(&app, None);
                });
            }

            // Some Linux desktops (stock GNOME) show no tray icons at all, so a
            // launch by hand opens the panel; a login launch stays in the tray.
            #[cfg(target_os = "linux")]
            if !std::env::args().any(|arg| arg == autostart::AUTOSTART_ARG) {
                tray::show_main(app.handle(), None);
            }

            // Menu-bar agent: no Dock icon / app-switcher entry on macOS.
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            // The panel deliberately stays open when it loses focus (like the
            // agent-status widget) — it's dismissed only by toggling the tray
            // icon — so there's no focus-loss auto-hide here.
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Stepwise");
}

fn init_tracing() {
    use tracing_subscriber::{fmt, EnvFilter};
    let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info"));
    let _ = fmt().with_env_filter(filter).try_init();
}

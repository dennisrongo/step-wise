//! Menu-bar / taskbar tray. Left-click toggles the full panel; hovering the icon
//! shows a compact glance popover. Both anchor to the tray icon and flip by
//! platform — macOS menu bar at the top, Windows taskbar at the bottom. The
//! hover/placement behavior is modeled on the agent-status widget.
//!
//! Linux trays (AppIndicator / StatusNotifierItem) report no clicks, no hover
//! and no icon position: all they can do is show a menu. So there the menu
//! carries the same features — "Open Stepwise" for the click, and today's
//! numbers as its first lines for the hover glance.
use std::sync::Mutex;

use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, PhysicalPosition, Rect, WebviewWindow, Wry,
};
#[cfg(not(target_os = "linux"))]
use tauri::{PhysicalSize, WebviewUrl, WebviewWindowBuilder};
// Only the macOS window placement uses logical points.
#[cfg(target_os = "macos")]
use tauri::LogicalPosition;

use crate::health::WeekSummary;

const TRAY_ID: &str = "stepwise-tray";

/// Hover popover window label. It loads the same bundle as "main"; the frontend
/// renders the compact popover when it sees this label.
const HOVER_LABEL: &str = "hover";

/// Logical width of the hover window (card is 300 + 10px gutter each side for
/// the popover's shadow). Height is fit to content by the frontend; the width
/// stays fixed so the right-edge anchor under the icon holds.
#[cfg(not(target_os = "linux"))]
const HOVER_WIDTH: f64 = 320.0;

pub fn create_tray(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open Stepwise", true, None::<&str>)?;
    let refresh = MenuItem::with_id(app, "refresh", "Refresh now", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Stepwise", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&open, &refresh, &separator, &quit])?;
    #[cfg(target_os = "linux")]
    glance::add_to(app, &menu)?;
    app.manage(UpdateLine {
        menu: menu.clone(),
        item: MenuItem::with_id(app, "update", "", true, None::<&str>)?,
        text: Mutex::new(None),
    });

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("Stepwise")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "quit" => app.exit(0),
            "open" => {
                hide_hover(app);
                show_main(app, None);
            }
            "update" => {
                hide_hover(app);
                show_main(app, None);
                let _ = app.emit("update-requested", ());
            }
            "refresh" => {
                let _ = app.emit("refresh-requested", ());
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            let app = tray.app_handle();
            match event {
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    rect,
                    ..
                } => {
                    hide_hover(app);
                    toggle_main(app, Some(rect));
                }
                // Hovering previews today's glance without opening the full panel.
                TrayIconEvent::Enter { rect, .. } => show_hover(app, rect),
                TrayIconEvent::Leave { .. } => hide_hover(app),
                _ => {}
            }
        });

    // macOS gets a monochrome footprint template glyph, which it tints to the
    // menu bar. Nothing else does that, and a black glyph disappears on a dark
    // taskbar or GNOME's top bar, so Windows and Linux get a colour one.
    #[cfg(target_os = "macos")]
    let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png"));
    #[cfg(not(target_os = "macos"))]
    let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/tray-color.png"));
    if let Some(icon) = icon.ok().or_else(|| app.default_window_icon().cloned()) {
        // Only macOS has template images; elsewhere this is a plain icon.
        builder = builder.icon_templated(icon);
    }
    builder.build(app)?;

    #[cfg(not(target_os = "linux"))]
    build_hover_window(app)?;
    Ok(())
}

/// Pre-create the hover popover (hidden) so it's loaded and listening before the
/// first hover. Borderless, transparent, non-focusing, always-on-top — a passive
/// preview that never steals focus from whatever the user is doing.
#[cfg(not(target_os = "linux"))]
fn build_hover_window(app: &AppHandle) -> tauri::Result<()> {
    if app.get_webview_window(HOVER_LABEL).is_some() {
        return Ok(());
    }
    let builder = WebviewWindowBuilder::new(app, HOVER_LABEL, WebviewUrl::App("index.html".into()))
        .title("Stepwise")
        .inner_size(HOVER_WIDTH, 200.0)
        .resizable(false)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .visible(false);
    // Windows: an opaque window gets a real OS drop-shadow; a transparent
    // borderless WebView2 window has none and shows a dead margin. macOS keeps
    // the transparent floating-popover look (its CSS paints the shadow into the
    // 10px margin). Mirrors the place_window cfg-branch below.
    #[cfg(target_os = "windows")]
    let builder = builder.transparent(false).shadow(true);
    #[cfg(not(target_os = "windows"))]
    let builder = builder.transparent(true).shadow(false);
    builder.build()?;
    Ok(())
}

fn toggle_main(app: &AppHandle, rect: Option<Rect>) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    if win.is_visible().unwrap_or(false) {
        let _ = win.hide();
        return;
    }
    show_main(app, rect);
}

/// Open the panel and bring it to the front. Without a click's `rect` it goes to
/// wherever the tray icon is.
pub fn show_main(app: &AppHandle, rect: Option<Rect>) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    let rect = rect.or_else(|| app.tray_by_id(TRAY_ID)?.rect().ok()?);
    position(&win, rect);
    let _ = win.show();
    // macOS can re-place a window onto another monitor when it becomes visible;
    // re-assert so the panel lands on the display whose menu bar was clicked.
    position(&win, rect);
    let _ = win.set_focus();
    // Signal the frontend that the panel was genuinely opened (not merely
    // re-focused by a stray click). The frontend uses this to replay the
    // entrance animation + count-up exactly once per open, instead of keying
    // off focus events — which fire on every click on Windows and re-triggered
    // the whole dashboard's mount animation.
    let _ = app.emit("panel-opened", ());
}

fn show_hover(app: &AppHandle, rect: Rect) {
    // Don't compete with the full panel when it's already open.
    if app
        .get_webview_window("main")
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false)
    {
        return;
    }
    let Some(win) = app.get_webview_window(HOVER_LABEL) else {
        return;
    };
    position(&win, Some(rect));
    let _ = win.show();
    position(&win, Some(rect));
    // Tell the popover to refresh its numbers as it appears.
    let _ = app.emit("hover-show", ());
}

fn hide_hover(app: &AppHandle) {
    if let Some(win) = app.get_webview_window(HOVER_LABEL) {
        let _ = win.hide();
        // Let the popover stop its auto-refresh loop — no polling while hidden.
        let _ = app.emit("hover-hide", ());
    }
}

/// Place a tray window relative to the icon. Anchor flips by platform; falls
/// back to a monitor corner when there's no icon geometry.
#[cfg(not(target_os = "linux"))]
fn position(window: &WebviewWindow, rect: Option<Rect>) {
    let Some(rect) = rect else {
        place_fallback(window);
        return;
    };
    let pos = rect.position.to_physical::<f64>(1.0);
    let size = rect.size.to_physical::<f64>(1.0);
    place_window(window, pos.x, pos.y, size.width, size.height);
}

/// Linux: there is no icon geometry, but the panel is opened from the tray menu,
/// so the pointer is next to the icon. Use the work-area corner nearest to it,
/// wherever this desktop keeps its tray. (Wayland lets no app place its own
/// windows; there the compositor decides, and the header can be dragged.)
#[cfg(target_os = "linux")]
fn position(window: &WebviewWindow, _rect: Option<Rect>) {
    let cursor = window
        .cursor_position()
        .ok()
        .map(|p| (p.x as i32, p.y as i32))
        // What Wayland reports for "unknown".
        .filter(|p| *p != (0, 0));
    let monitor = cursor
        .and_then(|(x, y)| window.monitor_from_point(x as f64, y as f64).ok()?)
        .or_else(|| window.primary_monitor().ok()?)
        .or_else(|| window.available_monitors().ok()?.into_iter().next());
    let (Some(monitor), Some(config)) = (monitor, window.app_handle().config().app.windows.first())
    else {
        return;
    };
    // The configured size: GTK doesn't know the real one until after mapping.
    let scale = monitor.scale_factor();
    let size = (
        (config.width * scale).round() as i32,
        (config.height * scale).round() as i32,
    );
    let area = monitor.work_area();
    let area = (
        area.position.x,
        area.position.y,
        area.size.width as i32,
        area.size.height as i32,
    );
    let (x, y) = nearest_corner(cursor, area, size);
    let _ = window.set_position(PhysicalPosition::new(x, y));
}

/// Top-left position for a window of `size` in the corner of `area`
/// (x, y, width, height) nearest to `cursor`; top-right when that's unknown.
#[cfg(any(target_os = "linux", test))]
fn nearest_corner(
    cursor: Option<(i32, i32)>,
    area: (i32, i32, i32, i32),
    size: (i32, i32),
) -> (i32, i32) {
    let (x, y, w, h) = area;
    let (left, bottom) = match cursor {
        Some((cx, cy)) => (cx < x + w / 2, cy > y + h / 2),
        None => (false, false),
    };
    (
        if left { x } else { x + (w - size.0).max(0) },
        if bottom { y + (h - size.1).max(0) } else { y },
    )
}

/// macOS: hang the window off the menu-bar icon — top edge just below the menu
/// bar, right edge aligned with the icon's right edge so it extends down-left.
/// Math in logical points (uniform across mixed-DPI displays).
#[cfg(target_os = "macos")]
fn place_window(window: &WebviewWindow, icon_x: f64, icon_y: f64, icon_w: f64, icon_h: f64) {
    let Some(scale) = icon_display_scale(window, icon_x, icon_y) else {
        place_fallback(window);
        return;
    };
    let icon_right = (icon_x + icon_w) / scale;
    let menubar_bottom = (icon_y + icon_h) / scale;
    let win_scale = window.scale_factor().unwrap_or(1.0).max(0.01);
    let win_w = window.outer_size().map(|s| s.width as f64).unwrap_or(0.0) / win_scale;
    let _ = window.set_position(LogicalPosition::new(icon_right - win_w, menubar_bottom));
}

/// Windows: pin to the bottom-right corner of the monitor's work area (flush
/// above the taskbar). The tray icon often lives in the hidden-icons flyout, so
/// the work-area corner is a more stable anchor than the icon rect.
#[cfg(target_os = "windows")]
fn place_window(window: &WebviewWindow, icon_x: f64, icon_y: f64, _icon_w: f64, _icon_h: f64) {
    let Some(monitor) = icon_monitor(window, icon_x, icon_y) else {
        place_fallback(window);
        return;
    };
    let wa = monitor.work_area();
    let outer = window.outer_size().unwrap_or_default();
    let x = wa.position.x + wa.size.width as i32 - outer.width as i32;
    let y = wa.position.y + wa.size.height as i32 - outer.height as i32;
    let _ = window.set_position(PhysicalPosition::new(x, y));
}

#[cfg(target_os = "windows")]
fn icon_monitor(window: &WebviewWindow, phys_x: f64, phys_y: f64) -> Option<tauri::Monitor> {
    let (x, y) = (phys_x as i32, phys_y as i32);
    window.available_monitors().ok()?.into_iter().find(|m| {
        let p = m.position();
        let s = m.size();
        x >= p.x && x < p.x + s.width as i32 && y >= p.y && y < p.y + s.height as i32
    })
}

/// Scale factor of the display the tray icon sits on, resolved by reinterpreting
/// the physical icon coordinate in each monitor's scale and picking the monitor
/// where the icon sits closest to the right edge (where menu-bar icons live).
#[cfg(target_os = "macos")]
fn icon_display_scale(window: &WebviewWindow, phys_x: f64, phys_y: f64) -> Option<f64> {
    let mut best: Option<(f64, f64)> = None;
    for m in window.available_monitors().ok()? {
        let s = m.scale_factor();
        if s <= 0.0 {
            continue;
        }
        let (left, top) = (m.position().x as f64 / s, m.position().y as f64 / s);
        let (w, h) = (m.size().width as f64 / s, m.size().height as f64 / s);
        let (cx, cy) = (phys_x / s, phys_y / s);
        if cx >= left && cx <= left + w && cy >= top && cy <= top + h {
            let dist_right = (left + w) - cx;
            if best.map_or(true, |(_, d)| dist_right < d) {
                best = Some((s, dist_right));
            }
        }
    }
    best.map(|(s, _)| s)
}

/// Corner fallback when there's no icon geometry (menu-driven open, or a failed
/// scale lookup): top-right on macOS, bottom-right above the taskbar on Windows.
#[cfg(not(target_os = "linux"))]
fn place_fallback(window: &WebviewWindow) {
    if let Ok(Some(monitor)) = window.primary_monitor() {
        let scale = monitor.scale_factor();
        let msize = monitor.size();
        let wsize = window.outer_size().unwrap_or(PhysicalSize {
            width: 320,
            height: 200,
        });
        let margin = (10.0 * scale) as i32;
        let x = (msize.width as i32 - wsize.width as i32 - margin).max(0);
        #[cfg(target_os = "windows")]
        let y = (msize.height as i32 - wsize.height as i32 - (48.0 * scale) as i32).max(0);
        #[cfg(not(target_os = "windows"))]
        let y = (28.0 * scale) as i32;
        let _ = window.set_position(PhysicalPosition::new(x, y));
    }
}

/// The menu's line about a new version. It is only in there while there is one.
struct UpdateLine {
    menu: Menu<Wry>,
    item: MenuItem<Wry>,
    text: Mutex<Option<String>>,
}

pub fn set_update(app: &AppHandle, text: Option<String>) {
    let line = app.state::<UpdateLine>();
    let mut shown = line.text.lock().unwrap();
    if *shown == text {
        return;
    }
    let result = match (&*shown, &text) {
        (_, None) => line.menu.remove(&line.item),
        (Some(_), Some(text)) => line.item.set_text(text),
        // Above the separator and "Quit" at the end.
        (None, Some(text)) => line.item.set_text(text).and_then(|()| {
            let end = line.menu.items()?.len();
            line.menu.insert(&line.item, end.saturating_sub(2))
        }),
    };
    match result {
        Ok(()) => *shown = text,
        Err(e) => tracing::warn!("failed to show the update in the tray menu: {e}"),
    }
}

/// Tell the tray menu about a freshly fetched week, or that there's no account
/// (`None`). Only Linux shows it; the hover popover does this job elsewhere.
pub fn set_glance(app: &AppHandle, week: Option<&WeekSummary>) {
    #[cfg(target_os = "linux")]
    glance::update(app, week);
    #[cfg(not(target_os = "linux"))]
    let _ = (app, week);
}

/// Today's numbers as the first two lines of the Linux tray menu.
#[cfg(any(target_os = "linux", test))]
mod glance {
    use crate::health::{DaySummary, WeekSummary};

    #[cfg(target_os = "linux")]
    use tauri::{
        menu::{Menu, MenuItem, PredefinedMenuItem},
        AppHandle, Manager, Wry,
    };

    #[cfg(target_os = "linux")]
    struct Lines {
        steps: MenuItem<Wry>,
        synced: MenuItem<Wry>,
    }

    #[cfg(target_os = "linux")]
    pub fn add_to(app: &AppHandle, menu: &Menu<Wry>) -> tauri::Result<()> {
        let steps = MenuItem::with_id(app, "glance-steps", "Stepwise", false, None::<&str>)?;
        let synced =
            MenuItem::with_id(app, "glance-synced", "Not synced yet", false, None::<&str>)?;
        let separator = PredefinedMenuItem::separator(app)?;
        menu.prepend_items(&[&steps, &synced, &separator])?;
        app.manage(Lines { steps, synced });
        Ok(())
    }

    #[cfg(target_os = "linux")]
    pub fn update(app: &AppHandle, week: Option<&WeekSummary>) {
        let Some(lines) = app.try_state::<Lines>() else {
            return;
        };
        let now = chrono::Local::now().format("%-I:%M %p").to_string();
        let [steps, synced] = text(week, &now);
        let _ = lines.steps.set_text(steps);
        let _ = lines.synced.set_text(synced);
    }

    /// The menu can't refresh as it opens, so it gives the clock time of the
    /// sync: "3 min ago" would quietly become untrue.
    fn text(week: Option<&WeekSummary>, now: &str) -> [String; 2] {
        let Some(week) = week else {
            return [
                "Not connected".to_string(),
                "Open Stepwise to connect Google Health".to_string(),
            ];
        };
        let steps = match week.days.iter().find(|d| d.is_today) {
            Some(today) => today_text(today),
            None => "No steps yet today".to_string(),
        };
        [steps, format!("Synced at {now}")]
    }

    fn today_text(day: &DaySummary) -> String {
        if day.steps == 0 {
            return "No steps yet today".to_string();
        }
        let steps = thousands(day.steps);
        match day.goal.saturating_sub(day.steps) {
            0 => format!("{steps} steps · goal reached"),
            left => format!("{steps} steps · {} to go", thousands(left)),
        }
    }

    fn thousands(n: u64) -> String {
        let digits = n.to_string();
        let mut out = String::new();
        for (i, c) in digits.chars().enumerate() {
            if i > 0 && (digits.len() - i) % 3 == 0 {
                out.push(',');
            }
            out.push(c);
        }
        out
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use crate::health::demo;

        #[test]
        fn shows_today_against_the_goal() {
            let [steps, synced] = text(Some(&demo::week(10_000)), "2:14 PM");
            assert_eq!(steps, "8,427 steps · 1,573 to go");
            assert_eq!(synced, "Synced at 2:14 PM");
            let [steps, _] = text(Some(&demo::week(8_000)), "2:14 PM");
            assert_eq!(steps, "8,427 steps · goal reached");
        }

        #[test]
        fn never_invents_numbers() {
            assert_eq!(text(None, "2:14 PM")[0], "Not connected");
            let mut week = demo::week(10_000);
            week.days.last_mut().unwrap().steps = 0;
            assert_eq!(text(Some(&week), "2:14 PM")[0], "No steps yet today");
        }

        #[test]
        fn groups_thousands() {
            assert_eq!(thousands(999), "999");
            assert_eq!(thousands(1_000), "1,000");
            assert_eq!(thousands(1_234_567), "1,234,567");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::nearest_corner;

    #[test]
    fn opens_in_the_corner_nearest_the_tray() {
        // 1920x1080 with a 32px top bar; and a second monitor to its right.
        let area = (0, 32, 1920, 1048);
        let size = (380, 660);
        assert_eq!(nearest_corner(Some((1800, 10)), area, size), (1540, 32));
        assert_eq!(nearest_corner(Some((1800, 1070)), area, size), (1540, 420));
        assert_eq!(nearest_corner(Some((20, 1070)), area, size), (0, 420));
        assert_eq!(nearest_corner(None, area, size), (1540, 32));
        let right = (1920, 0, 1280, 1024);
        assert_eq!(nearest_corner(Some((3100, 5)), right, size), (2820, 0));
    }

    #[test]
    fn stays_on_screen_when_the_work_area_is_too_small() {
        assert_eq!(nearest_corner(None, (0, 0, 300, 400), (380, 660)), (0, 0));
    }
}

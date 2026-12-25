# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Stepwise — a macOS, Windows and Linux menu-bar/tray health dashboard built with **Tauri 2**. A React frontend renders a ~360px tray panel; a Rust backend does all OAuth, HTTP, persistence, and OS work. It reads activity data from the **Google Health API v4** (synced from a Pixel phone). The numbers reflect the phone's last cloud sync, not a live counter — the UI deliberately never fakes a ticking value.

## Commands

```bash
npm install                      # frontend deps

# Run the full app (Tauri compiles Rust + serves the Vite frontend):
STEPWISE_DEMO=1 npm run tauri dev   # placeholder data, no Google creds needed
npm run tauri dev                   # real data (needs .env + in-app connect)

npm run build                    # tsc typecheck + vite build → dist/ (Tauri bundles this)
npm run tauri build              # produce the distributable app bundle

# Rust tests (must run from src-tauri/):
cd src-tauri && cargo test --all
cd src-tauri && cargo test --all demo_today_matches_the_design   # a single test by name
```

- **Lint/typecheck:** the frontend has no eslint; `tsc` (via `npm run build`) is the type gate (`strict`, `noUnusedLocals`, `noUnusedParameters`). For Rust use `cargo clippy` / `cargo fmt` from `src-tauri/`.
- **There is no frontend test runner.** All automated tests are Rust (`src-tauri/tests/` + `#[cfg(test)]` modules). CI (`.github/workflows/unit-tests.yml`) runs `npm run build` then `cargo test --all` on macOS/Windows/Ubuntu.
- Copy `.env.example` → `.env` and fill `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` (Desktop-app OAuth client) for real data. `.env` is gitignored.

## Architecture

**Thin frontend, rich backend.** The architectural rule is that all logic lives in Rust; React only renders state and calls typed commands.

- **Frontend (`src/`)** — components NEVER call Tauri `invoke()` directly. They go through the hook layer: `hooks/useHealth.ts` (the one domain hook the app uses) and the generic `hooks/useTauriCommand.ts`. `tauriReady.ts#isTauriReady()` detects whether the Tauri IPC bridge exists; when it doesn't (plain `npm run dev` in a browser), the hooks fall back to `mockData.ts` so the UI can be iterated without the backend.
- **Backend (`src-tauri/src/`)** — modular Tauri layout: `commands/` (IPC entry points), `oauth/`, `health/`, `encryption/`, `state/`, `storage/`, `settings/`, `platform/`, `error/`, `tray.rs`, `update.rs`, `notes.rs`. `lib.rs#run()` wires plugins, registers the command handler, and sets up the tray + windows.

### Adding a Tauri command (the end-to-end path)

1. Write `#[tauri::command] pub async fn …` in `commands/health.rs` or `commands/system.rs`.
2. Register it in the `tauri::generate_handler![…]` list in `src-tauri/src/lib.rs` — **forgetting this is the usual "command not found" cause.**
3. Call it from a hook in `src/hooks/` (never inline in a component), adding a demo fallback for browser-preview mode.
4. Keep the wire types camelCase: Rust structs use `#[serde(rename_all = "camelCase")]` to match `src/types.ts`.

### Conventions that span files

- **State locking discipline (`state/mod.rs`, `commands/health.rs`):** `AppState` lives behind a `tokio::sync::Mutex`. Commands lock, read/clone what they need (including `http` client and decrypted token), then **drop the guard before any network `.await`.** Never hold the lock across an await.
- **IPC error boundary:** internal modules use `thiserror` enums (`HealthError`, `OAuthError`, `EncryptionError`); `#[tauri::command]` functions stringify them to `Result<T, String>`. `error/mod.rs#ResultExt::into_string()` is the helper for `String`-returning storage code.
- **Secrets at rest (`encryption/mod.rs`, `settings/mod.rs`):** the OAuth refresh token is the only secret persisted, stored AES-256-GCM encrypted with an Argon2id key bound to a machine id (`platform::machine_id()`). It is never written in plaintext. JSON settings live in `app_data_dir` only — `storage/mod.rs` never writes user-chosen paths.
- **OAuth (`oauth/mod.rs`):** desktop loopback + PKCE. `start_flow` binds `127.0.0.1:0`, `wait_for_code` blocks on the redirect (runs inside `spawn_blocking`), `exchange_code`/`refresh` hit Google's token endpoint. State param is checked for CSRF.
- **Updates (`update.rs`, `useUpdate.ts`, `Update.tsx`):** Rust looks for new versions and holds the state, because a hidden web view's timers may not run; the page mirrors it from `update-status` events. Nothing downloads or restarts without a click. A new version opens its sheet once, as the panel opens (`offer`), and stays as a line in the panel and the tray menu. `tauri dev` has no updater; use `npx tauri build --debug` with `STEPWISE_UPDATES` / `STEPWISE_UPDATES_KEY`, or `scripts/check-update.mjs` and `scripts/try-update.mjs`.
- **Windows installer (`src-tauri/windows/hooks.nsh`):** removes the old program before Tauri's own steps, because an update starts while the app is still quitting. Without it about one update in ten fails.
- **Release notes (`releases/<version>.md`, `notes.rs`):** compiled in as *What's new*, so a version without its file doesn't build. `mockData.ts` has a copy for the browser preview.
- **Health data (`health/`):** behind a real Google source (`google.rs`) and a Demo source (`demo.rs`); demo is selected by `STEPWISE_DEMO=1`. **Steps** are the core metric (daily roll-up + intraday hourly) and the only *required* fetch — if steps fail the whole week fails and the UI shows the error. **Distance** and **active minutes** ride the same `activity_and_fitness` scope; **resting HR** (`health_metrics_and_measurements` scope) and **sleep** (`sleep` scope, via the `list` method — it has no `dailyRollUp`) need their own scopes, so they only populate after the user reconnects to grant them. Every metric except steps is **best-effort** (`optional()`): a per-metric failure (missing scope, transient error, unexpected shape) degrades to `None` (rendered `—`) and is logged — it never blanks the panel. Never fabricate a value. HR/sleep wire shapes are the least documented; `fetch_daily_resting_hr`/`fetch_sleep` log the raw response at `debug` to confirm fields against live data.

### Menu-bar form factor (`tray.rs`, `platform.ts`, `commands/system.rs`)

- Two windows load the **same** frontend bundle: `main` (full panel) and `hover` (compact glance; not created on Linux). `src/main.tsx` routes by `getCurrentWindow().label === "hover"` to render `HoverPopover` vs `App`. Both are created in `setup`, after the state they ask for is managed (`main` has `"create": false` in the config for that): a page that loads earlier gets errors from its first commands.
- On macOS the app is an `Accessory` (no Dock icon); the panel hides on focus loss like a native popover.
- **Linux tray icons only offer a menu** — no click or hover events, no icon position. So the tray menu is how the panel opens there, today's numbers are menu lines (`tray::set_glance`), the header has a close button and drags the window, and `useHealth` refreshes every 15 min while hidden (`TRAY_REFRESH_MS`) to keep those lines current. Anything reachable only by clicking or hovering the icon does not exist on Linux.
- Launching the app again always opens the panel (single-instance → `tray::show_main`). A login start passes `--autostart` and stays hidden.
- **Launch at login (`autostart.rs`, `platform::LoginItem`):** the OS entry is the truth, not the saved setting — if the user disables it in Task Manager or their desktop's startup settings, startup must not re-enable it. It is a no-op in dev (`tauri::is_dev()`), so test it with a real build (`npx tauri build --debug`).
- Window placement flips by platform: macOS hangs the window down from the menu-bar icon; Windows pins it to the bottom-right work area above the taskbar; Linux uses the work-area corner nearest the cursor on X11 (Wayland ignores app-chosen positions). On **Windows**, resize-and-reposition must happen in one native call via the `fit_tray_window` command — doing setSize then setPosition as two webview calls races WebView2's IPC and drops the second op. macOS uses a plain `setSize`. This branch lives in `platform.ts#fitWindowHeight`.

## Gotchas / before shipping

- The bundle identifier `com.dennisrongo.stepwise` in `src-tauri/tauri.conf.json` is permanent after distribution — confirm before any release.
- The logo's source is `src-tauri/icons/icon.svg` (copied to `docs/assets/logo.svg`); after editing it run `npx tauri icon src-tauri/icons/icon.svg`. The tray has its own cuts, drawn for 16px: `tray.svg` (macOS, black template) and `tray-color.svg` (Windows/Linux). Regenerate their PNGs with `npx tauri icon <file> -p 44 -o <folder>` / `-p 64`, then copy the result over.
- Files matching `*.backup`, `*.orig`, `*.temp`, `.gh-tokens.json` are gitignored and must never be committed.

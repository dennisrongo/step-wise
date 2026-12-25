<p align="center">
  <img src="docs/assets/logo.svg" alt="" width="96" />
</p>

<h1 align="center">Stepwise</h1>

<p align="center">
  Your steps, at a glance, in the menu bar or system tray.<br />
  A calm health dashboard for macOS, Windows and Linux, read from your Pixel via Google Health.
</p>

<p align="center">
  <a href="https://github.com/dennisrongo/step-wise/releases/latest"><img src="https://img.shields.io/github/v/release/dennisrongo/step-wise?label=download&color=0b62de" alt="Latest version" /></a>
  <a href="https://github.com/dennisrongo/step-wise/actions/workflows/unit-tests.yml"><img src="https://github.com/dennisrongo/step-wise/actions/workflows/unit-tests.yml/badge.svg?branch=main" alt="Tests" /></a>
</p>

<p align="center">
  <img src="docs/screenshots/dashboard.png" alt="The Stepwise panel in light and dark: 8,427 of 10,000 steps, the hours of the day, four metrics and the last seven days" />
</p>

> **Honest about freshness.** The numbers are your phone's *last cloud sync*, not a live pedometer. So the panel says
> "Synced 3 min ago" and never fakes a ticking counter.

## Install

Get the file for your system from the **[latest release](https://github.com/dennisrongo/step-wise/releases/latest)**.

| | File | Then |
|---|---|---|
| **macOS** 10.15 or newer, Apple silicon and Intel | `.dmg` | Drag Stepwise to Applications. Signed and notarized by Apple. |
| **Windows** 10 and 11, 64-bit | `.exe` | Run it. Windows may say "unknown publisher": choose *More info → Run anyway*. |
| **Linux**, 64-bit Intel/AMD, Ubuntu 22.04 or newer and its relatives | `.deb` | `sudo apt install ./Stepwise_*_amd64.deb` |
| **Linux**, other distributions from 2022 on | `.AppImage` | `chmod +x Stepwise_*.AppImage`, then start it. |

Then open Stepwise and connect your Google account. If Google doesn't let your account in, you can
[build Stepwise with a Google client of your own](#develop).

## What it does

- **Today against your goal**: steps, a ring, and how many are left. The goal is yours to set.
- **The shape of your day**: a bar for every hour. Point at one to read its count.
- **Four metrics**: resting heart rate, sleep, distance and active minutes, compared with yesterday.
- **The last 7 days**: click a day to see it in full.
- **Light and dark**: follows your system, or stays the way you set it.

<table>
  <tr>
    <td width="33%"><img src="docs/screenshots/glance.png" alt="The small card that appears when you point at the icon, in light and dark" /></td>
    <td width="33%"><img src="docs/screenshots/update.png" alt="The panel offering a new version, with what is new in it and the buttons Later and Update" /></td>
    <td width="33%"><img src="docs/screenshots/settings.png" alt="Settings: launch at login, appearance, daily step goal, active minutes and the Google account" /></td>
  </tr>
  <tr>
    <td valign="top"><b>A glance is enough.</b> Point at the icon and today's numbers appear. On Linux they are in the tray menu.</td>
    <td valign="top"><b>Updates come to you.</b> Stepwise finds a new version, shows what's new, and installs it when you say so.</td>
    <td valign="top"><b>Always there.</b> It starts quietly in the tray when you sign in. One switch turns that off.</td>
  </tr>
</table>

## On each system

| | macOS | Windows | Linux |
|---|---|---|---|
| **Open the panel** | Click the menu-bar icon | Click the tray icon | Tray menu → *Open Stepwise*, or start the app again |
| **Glance** | Point at the icon | Point at the icon | Today's steps in the tray menu |
| **Launch at login** | Yes | Yes | Yes |
| **Updates in the app** | Yes | Yes | Yes. The `.deb` asks for your password |

Everything else is the same on all three. Linux differs because its tray icons only offer a menu: apps don't get clicks
or hovers there.

- **GNOME** shows tray icons only with the [AppIndicator extension](https://extensions.gnome.org/extension/615/appindicator-support/) (Ubuntu ships it). Without it, start Stepwise again to open the panel.
- **Wayland** doesn't let apps place their own windows, so the panel opens where your desktop puts it. Drag it by its header. On X11 it opens in the screen corner nearest the tray.

If you turn Stepwise off in your system's own startup settings, it stays off.

## Your data

- **Straight from Google to your computer.** There is no Stepwise server and no analytics.
- **Read-only.** Stepwise can read activity, resting heart rate and sleep. It can't change or delete anything.
- **Encrypted.** The sign-in token is stored with AES-256-GCM, with a key bound to your computer (Argon2id). Signing in uses Google's desktop flow (loopback and PKCE).
- **Updates are signed.** The app checks the signature of every download and refuses what we didn't sign.

## Develop

Requires Node + Rust (Tauri 2 prerequisites). Then:

```bash
npm install
cp .env.example .env        # add GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET

# Preview with placeholder data — no Google needed:
STEPWISE_DEMO=1 npm run tauri dev

# Real data (after filling .env and connecting in-app):
npm run tauri dev
```

> Create an OAuth client of type **Desktop app** in Google Cloud Console, enable the **Google Health API**,
> and add yourself as a **Test user** — that lets you use the sensitive health scopes without full app
> verification (fine for personal use). See `.env.example`.

## Architecture

A thin React frontend over a rich Rust backend — all OAuth, HTTP, persistence, and OS work live in Rust.

| Layer | Where | Notes |
|---|---|---|
| **UI** | `src/` | React + TypeScript. Renders the panel states + Settings; calls Rust through typed hooks (no `invoke()` inline in components). |
| **OAuth** | `src-tauri/src/oauth/` | Loopback + PKCE desktop flow. |
| **Health** | `src-tauri/src/health/` | Daily roll-up + intraday interval calls, behind a provider with a real Google source and a demo source. |
| **Encryption** | `src-tauri/src/encryption/` | AES-256-GCM + Argon2id, machine-bound. |
| **Platform** | `src-tauri/src/platform/` | Per-OS machine-id and login item. |
| **Updates** | `src-tauri/src/update.rs` · `notes.rs` | Looks for a new version, fetches it, checks its signature and installs it. |
| **Tray** | `src-tauri/src/tray.rs` | Tray icon + menu → borderless, always-on-top panel; cross-platform anchoring. |
| **Core** | `commands/ · state/ · storage/ · settings/ · error/` | Standard modular Tauri layout. |

## Releasing

macOS leads: it owns the version and creates the GitHub release. Windows and Linux add their packages to it. Everything
is in **[docs/RELEASE.md](docs/RELEASE.md)**, and `/release-macos` and `/release-windows` drive it from Claude Code.

What's new in a version is written once, in [`releases/`](releases). The app, the update and the GitHub release all show it.

## Credits

Built by **[Dennis Rongo](https://dennisrongo.com)**.

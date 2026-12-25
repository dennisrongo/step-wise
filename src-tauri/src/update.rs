//! New versions of Stepwise itself: look for one, fetch it, put it in place.
//!
//! Looking happens by itself. Downloading and restarting wait for the user. The
//! state lives here rather than in the page because the panel is hidden most of
//! the time, and a hidden web view's timers may not run.
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::{Error, Update, Updater, UpdaterExt};

use crate::notes::{self, Notes};
use crate::state::AppState;
use crate::tray;

/// Sent to the page with the new [`UpdateStatus`] whenever it changes.
const EVENT: &str = "update-status";

/// The first look, once a login start has had time to get a network.
const FIRST_LOOK: Duration = Duration::from_secs(10);
/// How often to see whether a look is due. Much shorter than [`LOOK_EVERY`]:
/// timers stand still while a laptop sleeps, and a failed look is tried again.
const TICK: Duration = Duration::from_secs(15 * 60);
const LOOK_EVERY: Duration = Duration::from_secs(6 * 60 * 60);

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Phase {
    /// Nothing newer is known.
    #[default]
    None,
    Found,
    Downloading,
    /// Fetched and verified; a restart installs it.
    Ready,
    Installing,
}

/// Why something didn't work, for the page to put into words.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Problem {
    Offline,
    /// What arrived is not what we signed.
    Damaged,
    /// The system asked for permission and didn't get it.
    Refused,
    /// The app runs from a place where it can't be replaced.
    Loose,
    Failed,
}

impl From<Error> for Problem {
    fn from(e: Error) -> Self {
        tracing::warn!("update: {e}");
        match e {
            // Also when it breaks off halfway, which arrives as a decoding error.
            Error::Reqwest(_) | Error::Network(_) => Self::Offline,
            Error::Minisign(_)
            | Error::Base64(_)
            | Error::SignatureUtf8(_)
            | Error::SignedVersionMismatch { .. }
            | Error::MissingSignedVersion => Self::Damaged,
            Error::AuthenticationFailed | Error::PackageInstallFailed => Self::Refused,
            _ => Self::Failed,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStatus {
    pub phase: Phase,
    /// The new version and what's in it. Empty in [`Phase::None`].
    pub version: String,
    pub notes: Notes,
    pub percent: u8,
    pub problem: Option<Problem>,
    /// This version hasn't been shown yet: open it by itself, once.
    pub offer: bool,
    /// The first start of this version, for an "Updated to" that comes once.
    pub updated: bool,
    /// Installing asks for the user's password (Linux packages).
    pub asks_password: bool,
}

impl UpdateStatus {
    /// Take in what a look has found.
    fn found(&mut self, version: Option<(String, Notes)>, offered: Option<&str>) {
        // A version that is already on its way isn't replaced by a newer one.
        if !matches!(self.phase, Phase::None | Phase::Found) {
            return;
        }
        let Some((version, notes)) = version else {
            self.phase = Phase::None;
            self.version.clear();
            self.notes = Notes::default();
            self.problem = None;
            self.offer = false;
            return;
        };
        // Finding the same version again keeps the message that its download
        // broke off.
        if self.version != version {
            self.problem = None;
        }
        self.phase = Phase::Found;
        self.offer = offered != Some(version.as_str());
        self.version = version;
        self.notes = notes;
    }

    /// The tray menu's line, if there is anything to say.
    fn menu_line(&self) -> Option<String> {
        match self.phase {
            Phase::None => None,
            Phase::Found => Some(format!("Update to {}…", self.version)),
            Phase::Downloading | Phase::Installing => {
                Some(format!("Updating to {}…", self.version))
            }
            Phase::Ready => Some(format!("Restart to get {}…", self.version)),
        }
    }
}

#[derive(Default)]
struct Inner {
    status: UpdateStatus,
    update: Option<Update>,
    bytes: Vec<u8>,
}

pub struct Updates {
    /// `None` in dev builds, which there is nothing to replace.
    updater: Option<Updater>,
    inner: Mutex<Inner>,
}

impl Updates {
    pub fn new(app: &AppHandle, updated: bool) -> Self {
        let status = UpdateStatus {
            updated,
            asks_password: matches!(
                tauri::utils::platform::bundle_type(),
                Some(tauri::utils::config::BundleType::Deb)
            ),
            ..Default::default()
        };
        let updater = (!tauri::is_dev())
            .then(|| build(app))
            .and_then(|built| built.map_err(Problem::from).ok());
        Self {
            updater,
            inner: Mutex::new(Inner {
                status,
                ..Default::default()
            }),
        }
    }

    pub fn status(&self) -> UpdateStatus {
        self.inner.lock().unwrap().status.clone()
    }
}

fn build(app: &AppHandle) -> Result<Updater, Error> {
    let builder = app.updater_builder().configure_client(|client| {
        client
            .connect_timeout(Duration::from_secs(15))
            .read_timeout(Duration::from_secs(30))
    });
    // `scripts/check-update.mjs` brings its own server and key.
    let test = |name| std::env::var(name).ok().filter(|_| cfg!(debug_assertions));
    let address = test("STEPWISE_UPDATES").and_then(|a| a.parse().ok());
    match (address, test("STEPWISE_UPDATES_KEY")) {
        (Some(address), Some(key)) => builder.pubkey(key).endpoints(vec![address])?.build(),
        _ => builder.build(),
    }
}

fn updates(app: &AppHandle) -> Arc<Updates> {
    app.state::<Arc<Updates>>().inner().clone()
}

/// Change the status and tell the page and the tray menu.
fn change<T>(app: &AppHandle, with: impl FnOnce(&mut Inner) -> T) -> T {
    let updates = updates(app);
    let (out, status) = {
        let mut inner = updates.inner.lock().unwrap();
        let out = with(&mut inner);
        (out, inner.status.clone())
    };
    tray::set_update(app, status.menu_line());
    let _ = app.emit(EVENT, status);
    out
}

/// Look for a new version now and then, for as long as the app runs.
pub fn watch(app: AppHandle) {
    if updates(&app).updater.is_none() {
        return;
    }
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(FIRST_LOOK).await;
        let mut last = None;
        loop {
            // Someone still setting the app up has other things to do.
            let set_up = app
                .state::<tokio::sync::Mutex<AppState>>()
                .lock()
                .await
                .set_up();
            // Offline is nothing to bother anyone with; the next tick tries again.
            if set_up && due(last, SystemTime::now()) && look(&app).await.is_ok() {
                last = Some(SystemTime::now());
            }
            tokio::time::sleep(TICK).await;
        }
    });
}

fn due(last: Option<SystemTime>, now: SystemTime) -> bool {
    match last {
        None => true,
        // A clock that was set back would otherwise stop the looking.
        Some(last) => now.duration_since(last).map_or(true, |d| d >= LOOK_EVERY),
    }
}

/// Ask the server. A failure leaves everything as it was.
pub async fn look(app: &AppHandle) -> Result<UpdateStatus, Problem> {
    let updates = updates(app);
    let Some(updater) = &updates.updater else {
        return Ok(updates.status());
    };
    let update = match updater.check().await {
        // A version can be out for one system before the others.
        Err(Error::TargetNotFound(_) | Error::TargetsNotFound(_)) => None,
        answer => answer?,
    };
    let offered = app
        .state::<tokio::sync::Mutex<AppState>>()
        .lock()
        .await
        .settings
        .offered_update
        .clone();
    change(app, |inner| {
        let found = update.as_ref().map(|u| {
            (
                u.version.clone(),
                notes::parse(u.body.as_deref().unwrap_or("")),
            )
        });
        inner.status.found(found, offered.as_deref());
        if inner.status.phase == Phase::Found {
            inner.update = update;
        }
    });
    Ok(updates.status())
}

/// The new version, or that this one is new, has been shown.
pub async fn seen(app: &AppHandle) -> Result<(), String> {
    let version = change(app, |inner| {
        inner.status.updated = false;
        std::mem::take(&mut inner.status.offer).then(|| inner.status.version.clone())
    });
    if version.is_some() {
        let state = app.state::<tokio::sync::Mutex<AppState>>();
        let mut state = state.lock().await;
        state.settings.offered_update = version;
        state.settings.save(app)?;
    }
    Ok(())
}

pub async fn download(app: &AppHandle) {
    let update = change(app, |inner| {
        if inner.status.phase != Phase::Found {
            return None;
        }
        inner.status.phase = Phase::Downloading;
        inner.status.percent = 0;
        inner.status.problem = None;
        inner.update.clone()
    });
    let Some(update) = update else { return };
    let result = fetch(app, &update).await;
    change(app, |inner| match result {
        Ok(bytes) => {
            inner.bytes = bytes;
            inner.status.phase = Phase::Ready;
        }
        Err(problem) => {
            inner.status.phase = Phase::Found;
            inner.status.problem = Some(problem);
        }
    });
}

async fn fetch(app: &AppHandle, update: &Update) -> Result<Vec<u8>, Problem> {
    if std::env::current_exe().is_ok_and(|exe| loose(&exe.to_string_lossy())) {
        return Err(Problem::Loose);
    }
    let mut done = 0;
    let bytes = update
        .download(
            |more, total| {
                done += more as u64;
                let percent = percent(done, total);
                if updates(app).status().percent != percent {
                    change(app, |inner| inner.status.percent = percent);
                }
            },
            || {},
        )
        .await?;
    Ok(bytes)
}

/// Stops at 99: the signature is still to be checked. 0 when the size is unknown.
fn percent(done: u64, total: Option<u64>) -> u8 {
    match total {
        Some(total) if total > 0 => (done * 100 / total).min(99) as u8,
        _ => 0,
    }
}

/// macOS runs an app straight from its disk image, or from a hidden folder that
/// is gone next time, until it is moved to Applications.
fn loose(exe: &str) -> bool {
    cfg!(target_os = "macos")
        && (exe.starts_with("/Volumes/") || exe.contains("/AppTranslocation/"))
}

/// Put the new version in place and start it. Only returns if that failed.
pub async fn install(app: &AppHandle) {
    let ready = change(app, |inner| {
        if inner.status.phase != Phase::Ready {
            return None;
        }
        inner.status.phase = Phase::Installing;
        inner.status.problem = None;
        Some((inner.update.clone()?, inner.bytes.clone()))
    });
    let Some((update, bytes)) = ready else { return };
    // On Windows this ends the app and the installer starts it again. A Linux
    // package waits here for a password, so it can't block the runtime.
    let result = tauri::async_runtime::spawn_blocking(move || update.install(bytes)).await;
    let problem = match result {
        Ok(Ok(())) => app.restart(),
        Ok(Err(e)) => e.into(),
        Err(_) => Problem::Failed,
    };
    change(app, |inner| {
        inner.status.phase = Phase::Ready;
        inner.status.problem = Some(problem);
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn new(version: &str) -> Option<(String, Notes)> {
        Some((version.to_string(), notes::parse("Better.")))
    }

    #[test]
    fn a_version_is_offered_once() {
        let mut s = UpdateStatus::default();
        s.found(new("1.1.0"), None);
        assert_eq!(s.phase, Phase::Found);
        assert!(s.offer);
        s.found(new("1.1.0"), Some("1.1.0"));
        assert!(!s.offer);
        // The next one is offered again.
        s.found(new("1.2.0"), Some("1.1.0"));
        assert!(s.offer);
        assert_eq!(s.version, "1.2.0");
    }

    #[test]
    fn a_later_look_keeps_the_message_about_a_broken_download() {
        let mut s = UpdateStatus::default();
        s.found(new("1.1.0"), None);
        s.problem = Some(Problem::Offline);
        s.found(new("1.1.0"), None);
        assert_eq!(s.problem, Some(Problem::Offline));
        s.found(new("1.2.0"), None);
        assert_eq!(s.problem, None);
    }

    #[test]
    fn a_version_on_its_way_is_not_replaced() {
        for phase in [Phase::Downloading, Phase::Ready, Phase::Installing] {
            let mut s = UpdateStatus::default();
            s.found(new("1.1.0"), None);
            s.phase = phase;
            s.found(new("1.2.0"), None);
            s.found(None, None);
            assert_eq!((s.phase, s.version.as_str()), (phase, "1.1.0"));
        }
    }

    #[test]
    fn a_withdrawn_version_disappears() {
        let mut s = UpdateStatus::default();
        s.found(new("1.1.0"), None);
        s.found(None, None);
        assert_eq!(s.phase, Phase::None);
        assert_eq!(s.menu_line(), None);
        assert!(!s.offer);
    }

    #[test]
    fn looks_every_six_hours_by_the_clock_on_the_wall() {
        let now = SystemTime::now();
        assert!(due(None, now));
        assert!(!due(Some(now), now + Duration::from_secs(3_600)));
        assert!(due(Some(now), now + LOOK_EVERY));
        assert!(due(Some(now + LOOK_EVERY), now));
    }

    #[test]
    fn percent_waits_for_the_signature() {
        assert_eq!(percent(50, Some(200)), 25);
        assert_eq!(percent(200, Some(200)), 99);
        assert_eq!(percent(10, None), 0);
        assert_eq!(percent(10, Some(0)), 0);
    }

    #[test]
    fn only_a_mac_app_outside_applications_is_loose() {
        let mac = cfg!(target_os = "macos");
        assert_eq!(
            loose("/Volumes/Stepwise/Stepwise.app/Contents/MacOS/stepwise"),
            mac
        );
        assert_eq!(
            loose("/private/var/x/AppTranslocation/y/d/Stepwise.app"),
            mac
        );
        assert!(!loose("/Applications/Stepwise.app/Contents/MacOS/stepwise"));
    }
}

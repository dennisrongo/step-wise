import type { SyncStatus } from "../types";
import { dragRegion, isLinux } from "../platform";
import { hidePanel } from "../hooks/usePanelWindow";
import { CloseIcon, GearIcon, RefreshIcon } from "./icons";

// Honest freshness: a sync stamp, never a live ticking counter. Settings is the
// always-available home for the account actions, so they aren't trapped behind an
// error state.
export function Header({
  title = "Stepwise",
  status,
  syncing,
  onRefresh,
  onSettings,
}: {
  title?: string;
  status: SyncStatus | null;
  syncing: boolean;
  onRefresh?: () => void;
  onSettings?: () => void;
}) {
  const connected = status !== null && status.state !== "reconnect";
  let line = "Not connected";
  if (syncing) line = "Syncing…";
  else if (connected) line = `Synced ${status.lastSyncedLabel ?? "just now"}`;

  return (
    <header className="sw-head" {...dragRegion}>
      <div className="sw-head-main" {...dragRegion}>
        <h1 className="sw-title" {...dragRegion}>
          {title}
        </h1>
        <div className="sw-status" role="status">
          <span className={`sw-dot${connected || syncing ? "" : " warn"}`} />
          {line}
        </div>
      </div>
      {onRefresh && (
        <button
          type="button"
          className={`sw-icon-btn${syncing ? " busy" : ""}`}
          onClick={onRefresh}
          disabled={syncing}
          aria-label="Refresh now"
          title="Refresh now"
        >
          <RefreshIcon />
        </button>
      )}
      {onSettings && (
        <button
          type="button"
          className="sw-icon-btn"
          onClick={onSettings}
          aria-label="Settings"
          title="Settings"
        >
          <GearIcon />
        </button>
      )}
      <CloseButton />
    </header>
  );
}

/** Linux only: its tray icon can't toggle the panel shut the way it does on
 * macOS and Windows. */
export function CloseButton() {
  if (!isLinux) return null;
  return (
    <button
      type="button"
      className="sw-icon-btn"
      onClick={hidePanel}
      aria-label="Close"
      title="Close"
    >
      <CloseIcon />
    </button>
  );
}

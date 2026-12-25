import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";

import { isTauriReady } from "../tauriReady";
import { fitWindowHeight } from "../platform";
import { REFRESH_MS } from "../refreshInterval";
import { DEMO_STATUS, DEMO_WEEK } from "../mockData";
import { getGoal } from "../goal";
import { fmtSleep, nf, toGo } from "../format";
import type { DaySummary, SyncStatus, WeekSummary } from "../types";
import { ActiveIcon, DistanceIcon, HeartIcon, MoonIcon } from "./icons";
import { Ring } from "./Ring";

// Must match HOVER_WIDTH in tray.rs — Rust anchors the window's right edge to
// the tray icon, so the width stays fixed while we fit the height here.
const WIDTH = 320;

async function call<T>(command: string, fallback: T, args?: Record<string, unknown>): Promise<T> {
  if (!isTauriReady()) return fallback;
  return invoke<T>(command, args);
}

/**
 * Compact glance of today's activity, shown in its own borderless window when
 * the cursor hovers the tray icon. Refreshes on mount, on each `hover-show`
 * event, and then on the user's auto-refresh cadence while it's on screen —
 * polling stops on `hover-hide` so a hidden glance never hits Google. Fits its
 * window to the rendered card height.
 */
export function HoverPopover() {
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [today, setToday] = useState<DaySummary | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const s = await call<SyncStatus>("get_sync_status", DEMO_STATUS);
      setStatus(s);
      if (s.state === "reconnect") {
        setToday(null);
        return;
      }
      const w = await call<WeekSummary>("get_week_summary", DEMO_WEEK, { goal: getGoal() });
      setToday(w.days.find((d) => d.isToday) ?? w.days[w.days.length - 1] ?? null);
    } catch {
      /* keep last good values */
    }
  }, []);

  useEffect(() => {
    load();
    if (!isTauriReady()) return;

    let timer: ReturnType<typeof setInterval> | undefined;
    const stop = () => {
      if (timer) {
        clearInterval(timer);
        timer = undefined;
      }
    };
    // Refresh on a timer, but only while the glance is actually shown — polling
    // starts on `hover-show` and stops on `hover-hide`, so a hidden glance uses
    // no bandwidth.
    const start = () => {
      stop();
      timer = setInterval(() => void load(), REFRESH_MS);
    };

    const unShow = listen("hover-show", () => {
      void load();
      start();
    });
    const unHide = listen("hover-hide", stop);

    return () => {
      stop();
      unShow.then((f) => f());
      unHide.then((f) => f());
    };
  }, [load]);

  // Fit the window to the card's natural height; macOS grows down, Windows up.
  useLayoutEffect(() => {
    if (!isTauriReady() || !rootRef.current) return;
    const height = Math.max(80, Math.ceil(rootRef.current.offsetHeight));
    fitWindowHeight(getCurrentWindow(), WIDTH, height).catch(() => {});
  }, [status, today]);

  const reconnect = status?.state === "reconnect";

  return (
    <div className="hover-root" ref={rootRef}>
      <div className="pop">
        <div className="sw-status">
          <span className={`sw-dot${reconnect ? " warn" : ""}`} />
          {reconnect ? "Not connected" : `Synced ${status?.lastSyncedLabel ?? "—"}`}
        </div>
        <PopBody reconnect={reconnect} today={today} />
      </div>
    </div>
  );
}

function PopBody({ reconnect, today }: { reconnect: boolean; today: DaySummary | null }) {
  if (reconnect) return <div className="pop-note">Open Stepwise to connect Google Health.</div>;
  if (!today) return <div className="pop-note">Reading today's activity…</div>;

  return (
    <>
      <div className="pop-hero">
        <div>
          <div className="sw-steps">{nf(today.steps)}</div>
          <div className="sw-steps-sub">of {nf(today.goal)} steps</div>
          <div className={`sw-togo${today.steps >= today.goal ? " done" : ""}`}>{toGo(today)}</div>
        </div>
        <Ring pct={today.steps / today.goal} size={76} stroke={8} />
      </div>
      <div className="pop-metrics">
        <Metric
          hue="hr"
          label="Resting heart rate"
          icon={<HeartIcon />}
          value={today.restingHr}
          format={String}
        />
        <Metric
          hue="sleep"
          label="Sleep"
          icon={<MoonIcon />}
          value={today.sleepMinutes}
          format={fmtSleep}
        />
        <Metric
          hue="dist"
          label="Distance"
          icon={<DistanceIcon />}
          value={today.distanceMi}
          format={(mi) => `${mi.toFixed(1)} mi`}
        />
        <Metric
          hue="active"
          label="Active minutes"
          icon={<ActiveIcon />}
          value={today.activeMinutes}
          format={(min) => `${min}m`}
        />
      </div>
    </>
  );
}

function Metric({
  hue,
  label,
  icon,
  value,
  format,
}: {
  hue: string;
  label: string;
  icon: JSX.Element;
  value: number | null;
  format: (value: number) => string;
}) {
  return (
    <div title={label}>
      <span className={`hue-${hue}`}>{icon}</span>
      <span className="sr-only">{label}</span>
      {value === null ? "—" : format(value)}
    </div>
  );
}

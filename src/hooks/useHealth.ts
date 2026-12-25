import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauriReady } from "../tauriReady";
import { getActiveMode } from "../activeMode";
import { getGoal } from "../goal";
import { isLinux } from "../platform";
import { REFRESH_MS, TRAY_REFRESH_MS } from "../refreshInterval";
import { DEMO_STATUS, DEMO_WEEK } from "../mockData";
import type { DaySummary, RefreshResult, SyncStatus, WeekSummary } from "../types";

const DEMO_REFRESH: RefreshResult = { status: DEMO_STATUS, week: DEMO_WEEK };

// Thin command caller with a browser-preview fallback. Lives in the hook layer
// so components stay free of `invoke`.
async function call<T>(
  command: string,
  fallback: T,
  args?: Record<string, unknown>,
): Promise<T> {
  if (!isTauriReady()) {
    console.info(`[stepwise] browser preview — demo data for "${command}"`);
    return fallback;
  }
  return invoke<T>(command, args);
}

export interface HealthApi {
  status: SyncStatus | null;
  week: WeekSummary | null;
  selected: number;
  selectedDay: DaySummary | null;
  syncing: boolean;
  error: string | null;
  setSelected: (i: number) => void;
  selectToday: () => void;
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
  refreshNow: () => Promise<void>;
  /** Apply a new step goal to the already-loaded week in place. The goal is a
   * client-side threshold (the backend just stamps it), so there's nothing new
   * to fetch — restamping locally updates the ring instantly and avoids a
   * needless Google round-trip on every stepper click. */
  applyGoal: (goal: number) => void;
}

export function useHealth(): HealthApi {
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [week, setWeek] = useState<WeekSummary | null>(null);
  // By date, so a refresh doesn't move the selection; null follows today.
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const applyWeek = useCallback((w: WeekSummary) => {
    setWeek(w);
    setError(null);
  }, []);

  const loadWeek = useCallback(async () => {
    try {
      const w = await call<WeekSummary>("get_week_summary", DEMO_WEEK, {
        activeMode: getActiveMode(),
        goal: getGoal(),
      });
      applyWeek(w);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [applyWeek]);

  const applyStatus = useCallback(
    async (s: SyncStatus) => {
      setStatus(s);
      if (s.state !== "reconnect") await loadWeek();
    },
    [loadWeek],
  );

  // Apply a `refresh_now` result in one shot — its `week` is already the fresh
  // fetch, so there's no follow-up `get_week_summary`.
  const applyRefresh = useCallback(
    (r: RefreshResult) => {
      setStatus(r.status);
      applyWeek(r.week);
    },
    [applyWeek],
  );

  useEffect(() => {
    call<SyncStatus>("get_sync_status", DEMO_STATUS)
      .then(applyStatus)
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [applyStatus]);

  const run = useCallback(
    async (command: string, args?: Record<string, unknown>) => {
      setSyncing(true);
      setError(null);
      try {
        const s = isTauriReady()
          ? await invoke<SyncStatus>(command, args)
          : DEMO_STATUS;
        await applyStatus(s);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setSyncing(false);
      }
    },
    [applyStatus],
  );

  const connect = useCallback(() => run("connect_google_health"), [run]);
  const disconnect = useCallback(() => run("disconnect"), [run]);

  // Manual refresh: visible syncing state + a single `refresh_now` that returns
  // both the fresh status and the week, so we apply them without a second fetch.
  const refreshNow = useCallback(async () => {
    setSyncing(true);
    setError(null);
    try {
      const r = isTauriReady()
        ? await invoke<RefreshResult>("refresh_now", { activeMode: getActiveMode(), goal: getGoal() })
        : DEMO_REFRESH;
      applyRefresh(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSyncing(false);
    }
  }, [applyRefresh]);

  // The same single-fetch refresh for the auto-refresh loop, but silent: it
  // advances the "Synced …" stamp and the numbers without toggling the visible
  // `syncing` state (no dim/spinner per tick). Errors are swallowed — a
  // transient failure on a background tick shouldn't blank the UI.
  const quietBusy = useRef(false);
  const refreshQuiet = useCallback(async () => {
    if (quietBusy.current) return;
    quietBusy.current = true;
    try {
      const r = isTauriReady()
        ? await invoke<RefreshResult>("refresh_now", { activeMode: getActiveMode(), goal: getGoal() })
        : DEMO_REFRESH;
      applyRefresh(r);
    } catch {
      /* keep last good values */
    } finally {
      quietBusy.current = false;
    }
  }, [applyRefresh]);

  // Auto-refresh every 15s, but only while the panel is actually visible. The
  // panel stays open when it loses focus (it's dismissed only by toggling the
  // tray icon), so we gate on the window's visibility — like agent-status —
  // rather than focus: a hidden panel polls nothing, while an open one keeps
  // its numbers live even when you're working in another app. Also skips while
  // disconnected or a manual sync is already running.
  // Linux also gets a slow tick while hidden, for the tray menu's numbers.
  const statusRef = useRef<SyncStatus | null>(null);
  const syncingRef = useRef(false);
  useEffect(() => {
    statusRef.current = status;
  }, [status]);
  useEffect(() => {
    syncingRef.current = syncing;
  }, [syncing]);

  useEffect(() => {
    let lastRefresh = Date.now();
    const tick = async () => {
      if (syncingRef.current) return;
      if (statusRef.current?.state === "reconnect") return;
      if (isTauriReady()) {
        const visible = await getCurrentWindow().isVisible().catch(() => true);
        if (!visible && !(isLinux && Date.now() - lastRefresh >= TRAY_REFRESH_MS)) return;
      } else if (document.visibilityState !== "visible") {
        return;
      }
      lastRefresh = Date.now();
      void refreshQuiet();
    };

    const timer = setInterval(() => void tick(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [refreshQuiet]);

  // Refresh the instant the panel regains focus (or the tab becomes visible),
  // independent of the interval above. WebView2/Chromium throttles background
  // timers — a persistent panel left open behind another window has its 15s
  // tick clamped (down to ~1/min after a few minutes), so the numbers can sit
  // stale until you look back at it. This makes them current the moment you do.
  // No value is computed here — it just calls the same fetch sooner.
  useEffect(() => {
    if (!isTauriReady()) {
      const onVis = () => {
        if (document.visibilityState === "visible") void refreshQuiet();
      };
      document.addEventListener("visibilitychange", onVis);
      return () => document.removeEventListener("visibilitychange", onVis);
    }
    const un = getCurrentWindow().onFocusChanged(({ payload: focused }) => {
      if (focused) void refreshQuiet();
    });
    return () => {
      void un.then((f) => f());
    };
  }, [refreshQuiet]);

  // "Refresh now" in the tray menu.
  useEffect(() => {
    if (!isTauriReady()) return;
    const un = listen("refresh-requested", () => {
      if (statusRef.current?.state !== "reconnect") void refreshQuiet();
    });
    return () => {
      void un.then((f) => f());
    };
  }, [refreshQuiet]);

  const applyGoal = useCallback((goal: number) => {
    setWeek((w) =>
      w ? { days: w.days.map((d) => (d.goal === goal ? d : { ...d, goal })) } : w,
    );
  }, []);

  const days = week?.days ?? [];
  const picked = days.findIndex((d) => (selectedDate ? d.date === selectedDate : d.isToday));
  const selected = picked >= 0 ? picked : Math.max(0, days.length - 1);
  const selectedDay = days[selected] ?? null;

  const setSelected = (i: number) => {
    const day = days[i];
    if (day) setSelectedDate(day.isToday ? null : day.date);
  };
  const selectToday = useCallback(() => setSelectedDate(null), []);

  return {
    status,
    week,
    selected,
    selectedDay,
    syncing,
    error,
    setSelected,
    selectToday,
    connect,
    disconnect,
    refreshNow,
    applyGoal,
  };
}

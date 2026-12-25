import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { isTauriReady } from "../tauriReady";
import { DEMO_NOTES, DEMO_UPDATE } from "../mockData";
import type { Notes, UpdateProblem, UpdateStatus } from "../types";

const NOTHING: UpdateStatus = {
  phase: "none",
  version: "",
  notes: { summary: "", sections: [] },
  percent: 0,
  problem: null,
  offer: false,
  updated: false,
  asksPassword: false,
};

/** What "Check for updates" came back with, when that isn't a new version. */
export type CheckResult = "newest" | UpdateProblem | null;

export interface UpdateApi {
  status: UpdateStatus;
  checking: boolean;
  checked: CheckResult;
  /** Look now. True when there is a new version to show. */
  check: () => Promise<boolean>;
  seen: () => void;
  download: () => void;
  install: () => void;
}

/**
 * New versions of the app. Rust looks for them and holds the state (see
 * `update.rs`); this mirrors it and passes on what the user decides.
 */
export function useUpdate(): UpdateApi {
  const [status, setStatus] = useState(NOTHING);
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState<CheckResult>(null);

  useEffect(() => {
    if (!isTauriReady()) return;
    const un = listen<UpdateStatus>("update-status", (e) => setStatus(e.payload));
    // After listening, so no change falls in between.
    void un.then(() => invoke<UpdateStatus>("update_status")).then(setStatus);
    return () => {
      void un.then((f) => f());
    };
  }, []);

  const check = useCallback(async () => {
    setChecking(true);
    setChecked(null);
    try {
      const s = isTauriReady() ? await invoke<UpdateStatus>("update_check") : DEMO_UPDATE;
      setStatus(s);
      if (s.phase === "none") setChecked("newest");
      return s.phase !== "none";
    } catch (e) {
      setChecked(e as UpdateProblem);
      return false;
    } finally {
      setChecking(false);
    }
  }, []);

  const seen = useCallback(() => {
    if (isTauriReady()) void invoke("update_seen").catch(() => {});
    else setStatus((s) => ({ ...s, offer: false, updated: false }));
  }, []);
  const download = useCallback(() => {
    if (isTauriReady()) void invoke("update_download");
    else setStatus((s) => ({ ...s, phase: "ready" }));
  }, []);
  const install = useCallback(() => {
    if (isTauriReady()) void invoke("update_install");
  }, []);

  return { status, checking, checked, check, seen, download, install };
}

/** What the running version brought; null until the backend answers. */
export function useWhatsNew(): Notes | null {
  const [notes, setNotes] = useState<Notes | null>(isTauriReady() ? null : DEMO_NOTES);
  useEffect(() => {
    if (isTauriReady()) void invoke<Notes>("whats_new").then(setNotes);
  }, []);
  return notes;
}

/** Runs when "Update to …" is picked in the tray menu. */
export function useUpdateRequest(onRequest: () => void): void {
  useEffect(() => {
    if (!isTauriReady()) return;
    const un = listen("update-requested", onRequest);
    return () => {
      void un.then((f) => f());
    };
  }, [onRequest]);
}

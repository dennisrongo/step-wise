import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isTauriReady } from "../tauriReady";

// Launch-at-login lives in Rust (it's an OS-level registration), so unlike the
// localStorage-backed prefs this reads/writes through the backend, which reports
// what the OS will actually do. Defaults on — a menu-bar app is expected to
// persist across logins.
export function useLaunchOnStartup() {
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isTauriReady()) return;
    invoke<boolean>("get_launch_on_startup")
      .then(setEnabled)
      .catch(() => {});
  }, []);

  const toggle = useCallback(async (next: boolean) => {
    // Optimistic: reflect the choice immediately, roll back if the OS
    // registration fails so the toggle never lies about the real state.
    setEnabled(next);
    setError(null);
    if (!isTauriReady()) return;
    try {
      const applied = await invoke<boolean>("set_launch_on_startup", { enabled: next });
      setEnabled(applied);
    } catch (e) {
      setEnabled(!next);
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  return { enabled, error, toggle };
}

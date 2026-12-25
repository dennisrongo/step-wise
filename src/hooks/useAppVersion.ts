import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isTauriReady } from "../tauriReady";
import { DEMO_VERSION } from "../mockData";

/** The running app's version; null until the backend answers. */
export function useAppVersion(): string | null {
  const [version, setVersion] = useState<string | null>(
    isTauriReady() ? null : DEMO_VERSION,
  );
  useEffect(() => {
    if (!isTauriReady()) return;
    invoke<string>("app_version")
      .then(setVersion)
      .catch(() => {});
  }, []);
  return version;
}

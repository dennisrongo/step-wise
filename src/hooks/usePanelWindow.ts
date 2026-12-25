import { useEffect } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauriReady } from "../tauriReady";

/** Hide the panel; the app stays in the tray. */
export function hidePanel(): void {
  if (isTauriReady()) void getCurrentWindow().hide();
}

/** Run `onEscape` when Escape is pressed. */
export function useEscape(onEscape: () => void): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onEscape();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onEscape]);
}

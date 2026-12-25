import { useEffect, useRef, type ReactNode } from "react";

import { useAppVersion } from "../hooks/useAppVersion";
import { useWhatsNew, type CheckResult, type UpdateApi } from "../hooks/useUpdate";
import type { Notes, UpdateProblem, UpdateStatus } from "../types";
import { CloseIcon, DownloadIcon } from "./icons";

const PROBLEM: Record<UpdateProblem, string> = {
  offline: "The download broke off. Check your internet connection and try again.",
  damaged: "What arrived isn't the real update, so it wasn't used. Try again later.",
  refused: "The update needs your permission on this computer. Nothing was changed.",
  loose: "Move Stepwise to your Applications folder and open it from there. Then it can update.",
  failed: "The update didn't work this time. Nothing was changed.",
};

export function checkedText(checked: CheckResult): string | null {
  if (!checked) return null;
  if (checked === "newest") return "You have the newest version";
  if (checked === "offline") return "Couldn't check. Are you online?";
  return "Couldn't check. Try again later.";
}

/** The state of a new version in a few words. */
export function updateText({ phase, version, percent, problem }: UpdateStatus): string {
  switch (phase) {
    case "none":
      return "";
    case "found":
      return problem ? "Update stopped" : `Update to ${version}`;
    case "downloading":
      return `Updating, ${percent}%`;
    case "ready":
      return problem ? "Update not installed" : `Restart to get ${version}`;
    case "installing":
      return "Installing…";
  }
}

/** Along the bottom of the panel for as long as there's a new version, or once
 * to say that it has arrived. */
export function UpdateBar({
  update: { status, seen },
  onOpen,
  onNews,
}: {
  update: UpdateApi;
  onOpen: () => void;
  onNews: () => void;
}) {
  const version = useAppVersion();
  if (status.phase !== "none") {
    return (
      <button type="button" className="sw-update" data-testid="update-bar" onClick={onOpen}>
        <DownloadIcon />
        {updateText(status)}
      </button>
    );
  }
  if (!status.updated || !version) return null;
  return (
    <div className="sw-update" data-testid="update-bar" role="status">
      <span>Updated to {version}</span>
      <button type="button" className="link" onClick={onNews}>
        What's new
      </button>
      <button type="button" className="sw-icon-btn" onClick={seen} aria-label="Dismiss">
        <CloseIcon />
      </button>
    </div>
  );
}

/** What a new version brings, and the way to get it. */
export function UpdateSheet({ update, onClose }: { update: UpdateApi; onClose: () => void }) {
  const { status, download, install } = update;
  const version = useAppVersion();
  const { phase, percent, problem } = status;

  if (phase === "none") return null;
  if (phase === "found") {
    return (
      <Sheet
        title={`Stepwise ${status.version} is available`}
        sub={version && `You have ${version}.`}
        notes={status.notes}
        problem={problem}
      >
        <button type="button" className="btn" onClick={onClose}>
          Later
        </button>
        <button type="button" className="btn primary" onClick={download}>
          {problem ? "Try again" : "Update"}
        </button>
      </Sheet>
    );
  }
  if (phase === "downloading") {
    return (
      <Sheet title={`Downloading ${status.version}`} notes={status.notes}>
        <div
          className="sw-progress"
          role="progressbar"
          aria-label="Download"
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <i style={{ width: `${percent}%` }} />
        </div>
        <span className="sw-progress-num">{percent}%</span>
        <button type="button" className="btn" onClick={onClose}>
          Hide
        </button>
      </Sheet>
    );
  }
  return (
    <Sheet
      title={`Stepwise ${status.version} is ready`}
      sub={
        status.asksPassword
          ? "Your computer asks for your password, then Stepwise restarts."
          : "Stepwise closes for a moment and comes back."
      }
      notes={status.notes}
      problem={problem}
    >
      <button type="button" className="btn" onClick={onClose} disabled={phase === "installing"}>
        Later
      </button>
      <button
        type="button"
        className="btn primary"
        onClick={install}
        disabled={phase === "installing"}
      >
        {phase === "installing" ? "Installing…" : "Restart now"}
      </button>
    </Sheet>
  );
}

/** What the running version brought. */
export function NewsSheet({ onClose }: { onClose: () => void }) {
  const version = useAppVersion();
  const notes = useWhatsNew();
  if (!version || !notes) return null;
  return (
    <Sheet title={`What's new in ${version}`} notes={notes}>
      <button type="button" className="btn" onClick={onClose}>
        Done
      </button>
    </Sheet>
  );
}

function Sheet({
  title,
  sub,
  notes,
  problem,
  children,
}: {
  title: string;
  sub?: string | null;
  notes: Notes;
  problem?: UpdateProblem | null;
  children: ReactNode;
}) {
  // It can open by itself, so the focus goes to the title: on a button, a key
  // meant for something else would press it.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  return (
    <div className="sw-scrim">
      <section className="sw-sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
        <h2 id="sheet-title" className="sw-title" tabIndex={-1} ref={heading}>
          {title}
        </h2>
        {sub && <p className="sw-sheet-sub">{sub}</p>}
        {/* Scrolls with the keyboard too. */}
        <div className="sw-news" tabIndex={0} role="group" aria-label="What's new">
          <p>{notes.summary}</p>
          {notes.sections.map((section) => (
            <section key={section.name}>
              <h3>{section.name}</h3>
              <ul>
                {section.items.map((item, i) => (
                  <li key={i}>
                    {item.title && <b>{item.title}</b>}
                    <span>{item.text}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        {problem && (
          <p className="set-err" role="alert">
            {PROBLEM[problem]}
          </p>
        )}
        <div className="sw-sheet-actions">{children}</div>
      </section>
    </div>
  );
}
